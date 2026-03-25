"""
MERIDIAN FASTAPI BACKEND
Serwer AI który obsługuje chat, pamięć i ingest

FastAPI vs Flask vs Django:
- Flask: prosty, brak async, brak walidacji
- Django: duży, batteries-included, ale ciężki
- FastAPI: nowoczesny, async/await, automatyczna dokumentacja Swagger,
  walidacja przez Pydantic, wydajny jak Go dla I/O-bound tasks

Uruchomienie: uvicorn main:app --reload --port 8000
Dokumentacja: http://localhost:8000/docs (automatyczna, Swagger UI)
"""

import os
import sys

# Ustaw zmienne środowiskowe przed importem langchain
# LangSmith tracing – jeśli klucz jest ustawiony, automatycznie tracuje
from dotenv import load_dotenv
load_dotenv("../.env.local")

# Konfiguruj LangSmith jeśli dostępny
if os.getenv("LANGCHAIN_API_KEY"):
    os.environ["LANGCHAIN_TRACING_V2"] = "true"
    os.environ["LANGCHAIN_PROJECT"]    = os.getenv("LANGCHAIN_PROJECT", "meridian")

from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
import asyncio
import json

from models.schemas import ChatRequest, ChatResponse, IngestRequest, settings
from agents.orchestrator import run_agent, get_graph
from memory.short_term import short_term_memory
from memory.mem0_client import mem0


# ============================================================
# APLIKACJA FASTAPI
# ============================================================

app = FastAPI(
    title="Meridian AI Backend",
    description="Multi-agent AI system with short and long-term memory",
    version="2.0.0",
    docs_url="/docs",      # Swagger UI – automatyczna dokumentacja
    redoc_url="/redoc",    # ReDoc – alternatywna dokumentacja
)

# CORS – pozwól Next.js (localhost:3000) na dostęp do API
# W produkcji: ogranicz do konkretnej domeny Vercel
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://*.vercel.app",
        os.getenv("NEXT_PUBLIC_APP_URL", ""),
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# HEALTH CHECK
# ============================================================

@app.get("/health")
async def health_check():
    """Sprawdź czy serwer działa. Używane przez Vercel do monitorowania."""
    return {
        "status":  "ok",
        "version": "2.1.0",
        "agents":  ["project", "code", "memory", "general"],
        "memory":  {
            "short_term": "InMemoryChatMessageHistory (k=20, per session)",
            "long_term":  f"Mem0 ({mem0.mode} mode) – automatic extraction + deduplication",
        }
    }


# ============================================================
# CHAT ENDPOINT
# ============================================================

@app.post("/api/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    """
    Główny endpoint czatu – uruchamia multi-agent orchestrator.

    Przepływ:
    1. Załaduj pamięć (krótko + długotrwałą + encje)
    2. Supervisor decyduje który agent odpowie
    3. Agent wywołuje narzędzia (GitHub, Jira, Notion...)
    4. Zapisz rozmowę do pamięci
    5. Zwróć odpowiedź

    session_id: identyfikuje bieżącą sesję (krótkotrwała pamięć)
    user_id: identyfikuje użytkownika (długotrwała pamięć)
    """
    try:
        response = await run_agent(request)
        return response
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================
# MEMORY ENDPOINTS
# ============================================================

@app.get("/api/memory/{user_id}")
async def get_memories(user_id: str):
    """
    Pobierz wszystkie wspomnienia użytkownika.
    Używane przez UI do wyświetlania zakładki 'Pamięć'.
    """
    # Mem0 zwraca wszystko w jednej strukturze (fakty + encje razem)
    all_memories = await mem0.get_all(user_id)

    return {
        "provider": f"Mem0 ({mem0.mode} mode)",
        "long_term": [
            {
                "content":    m.get("memory", m.get("text", "")),
                "importance": m.get("score", 1.0),
                "id":         m.get("id", ""),
            }
            for m in all_memories
        ],
        # Mem0 nie rozdziela encji od faktów – wszystko jest w long_term
        "entities": [],
    }


@app.post("/api/memory/{user_id}/save")
async def save_memory(user_id: str, body: dict):
    """Ręcznie zapisz fakt do długotrwałej pamięci."""
    content    = body.get("content", "")
    importance = body.get("importance", 1.0)

    if not content:
        raise HTTPException(status_code=400, detail="content is required")

    memory_id = await asyncio.to_thread(
        mem0.save_fact_sync, content, user_id
    )
    return {"id": memory_id, "saved": content, "provider": "Mem0"}


@app.delete("/api/memory/{user_id}/session")
async def clear_session(user_id: str, session_id: str = "default"):
    """Wyczyść pamięć bieżącej sesji (krótkotrwałą)."""
    short_term_memory.clear_session(session_id)
    return {"cleared": session_id}


@app.get("/api/memory/{user_id}/sessions")
async def get_active_sessions(user_id: str):
    """Lista aktywnych sesji – przydatne do debugowania."""
    return {"sessions": short_term_memory.get_active_sessions()}


# ============================================================
# INGEST ENDPOINT
# ============================================================

@app.post("/api/ingest")
async def ingest_data(request: IngestRequest, background_tasks: BackgroundTasks):
    """
    Pobierz dane z zewnętrznych źródeł i zapisz do pgvector.

    BackgroundTasks: FastAPI uruchamia zadanie w tle i od razu zwraca odpowiedź.
    Użytkownik nie czeka 2 minuty – dostaje "started" i może robić co chce.
    """
    # Uruchom ingest w tle (nie blokuj requestu)
    background_tasks.add_task(_run_ingest, request)

    return {
        "status":  "started",
        "sources": request.sources,
        "message": "Ingest uruchomiony w tle. Sprawdź /api/ingest/status za chwilę."
    }


async def _run_ingest(request: IngestRequest):
    """Faktyczna logika ingestion – uruchamiana w tle."""
    # Import tu żeby nie spowalniać startu serwera
    from langchain_openai import OpenAIEmbeddings
    from supabase import create_client

    embeddings = OpenAIEmbeddings(
        model="text-embedding-3-small",
        api_key=settings.openai_api_key,
    )
    supabase = create_client(settings.supabase_url, settings.supabase_service_role_key)

    if "github" in request.sources and settings.github_token:
        from github import Github
        g    = Github(settings.github_token)
        repo = g.get_repo(f"{settings.github_owner}/{settings.github_repo}")

        docs   = []
        issues = list(repo.get_issues(state="all"))[:50]
        for issue in issues:
            docs.append({
                "content":    f"GitHub Issue #{issue.number}: {issue.title}\n{issue.body or ''}",
                "metadata":   {"type": "issue", "number": issue.number, "state": issue.state},
                "source":     "github",
                "source_id":  str(issue.number),
                "project_id": request.project_id,
            })

        if docs:
            texts   = [d["content"] for d in docs]
            vectors = embeddings.embed_documents(texts)
            for doc, vector in zip(docs, vectors):
                supabase.table("documents").upsert({
                    **doc,
                    "embedding": vector,
                }, on_conflict="source_id").execute()


# ============================================================
# GRAPH VISUALIZATION ENDPOINT
# ============================================================

@app.get("/api/graph")
async def get_graph_info():
    """
    Informacje o strukturze grafu LangGraph.
    Przydatne do debugowania i demonstracji architektury.
    """
    return {
        "nodes": [
            {"id": "memory_loader",  "description": "Ładuje kontekst z pamięci"},
            {"id": "supervisor",     "description": "Decyduje który agent odpowie"},
            {"id": "project_agent",  "description": "ReAct agent dla pytań PM"},
            {"id": "code_agent",     "description": "ReAct agent dla code review"},
            {"id": "memory_agent",   "description": "Odpowiada na pytania o pamięć"},
            {"id": "general_agent",  "description": "Ogólne pytania i small talk"},
            {"id": "memory_saver",   "description": "Zapisuje rozmowę do pamięci"},
        ],
        "edges": [
            {"from": "START",          "to": "memory_loader"},
            {"from": "memory_loader",  "to": "supervisor"},
            {"from": "supervisor",     "to": "project_agent",  "condition": "agent_type=project"},
            {"from": "supervisor",     "to": "code_agent",     "condition": "agent_type=code"},
            {"from": "supervisor",     "to": "memory_agent",   "condition": "agent_type=memory"},
            {"from": "supervisor",     "to": "general_agent",  "condition": "agent_type=general"},
            {"from": "project_agent",  "to": "memory_saver"},
            {"from": "code_agent",     "to": "memory_saver"},
            {"from": "memory_agent",   "to": "memory_saver"},
            {"from": "general_agent",  "to": "memory_saver"},
            {"from": "memory_saver",   "to": "END"},
        ],
        "memory_types": {
            "short_term": "InMemoryChatMessageHistory – ostatnie 20 wiadomości (RAM, per session)",
            "long_term":  f"Mem0 ({mem0.mode}) – automatyczna ekstrakcja + deduplicacja + wyszukiwanie semantyczne",
        }
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,    # auto-restart przy zmianie pliku (jak nodemon)
        log_level="info",
    )
