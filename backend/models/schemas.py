"""
PYDANTIC SCHEMAS – kształty danych w całym backendzie

Pydantic to biblioteka walidacji danych. Definiujesz klasę z typami,
a Pydantic automatycznie:
- sprawdza czy dane mają właściwy typ
- konwertuje typy (np. string "42" → int 42)
- generuje JSON schema (przydatne do dokumentacji API)

To odpowiednik Zod w TypeScript, ale dla Pythona.
"""

from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings
from typing import Optional, List, Literal
from datetime import datetime


# ============================================================
# KONFIGURACJA APLIKACJI
# BaseSettings czyta automatycznie z .env / zmiennych środowiskowych
# ============================================================

class Settings(BaseSettings):
    # LLM
    anthropic_api_key: str
    openai_api_key: str

    # Supabase – Next.js używa NEXT_PUBLIC_ prefix, Python czyta obie wersje
    supabase_url: str = Field(alias="NEXT_PUBLIC_SUPABASE_URL", default="")
    supabase_anon_key: str = Field(alias="NEXT_PUBLIC_SUPABASE_ANON_KEY", default="")
    supabase_service_role_key: str = Field(default="")

    # GitHub
    github_token: str = ""
    github_owner: str = ""
    github_repo:  str = ""

    # Jira (opcjonalne)
    jira_host:      str = ""
    jira_email:     str = ""
    jira_api_token: str = ""
    jira_project_key: str = ""

    # Notion (opcjonalne)
    notion_api_key:    str = ""
    notion_database_id: str = ""

    # Slack (opcjonalne)
    slack_bot_token: str = ""
    slack_channel_id: str = ""

    # LangSmith (tracing)
    langchain_api_key:     str = ""
    langchain_tracing_v2:  str = "true"
    langchain_project:     str = "meridian"

    class Config:
        env_file = "../.env.local"
        env_file_encoding = "utf-8"
        extra = "ignore"
        populate_by_name = True        # pozwala używać zarówno aliasu jak i nazwy pola


# Singleton – tworzymy raz, używamy wszędzie
settings = Settings()


# ============================================================
# WIADOMOŚCI CZATU
# ============================================================

class ChatMessage(BaseModel):
    role:      Literal["user", "assistant", "system"]
    content:   str
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class ChatRequest(BaseModel):
    """Co frontend wysyła do /api/chat"""
    query:      str                          # pytanie użytkownika
    session_id: str = "default"             # ID sesji (dla pamięci krótkotrwałej)
    user_id:    str = "anonymous"           # ID użytkownika (dla pamięci długotrwałej)
    is_demo:    bool = False                # tryb demo (bez prawdziwych API)


class ChatResponse(BaseModel):
    """Co backend zwraca do frontendu"""
    message:         str                    # odpowiedź agenta
    sources:         List[dict] = []        # dokumenty użyte do odpowiedzi
    memory_used:     List[str] = []         # fakty przywołane z długotrwałej pamięci
    entities_found:  List[str] = []         # encje wykryte w rozmowie
    agent_steps:     List[dict] = []        # jakie narzędzia agent użył (dla LangSmith)


# ============================================================
# PAMIĘĆ
# ============================================================

class MemoryEntry(BaseModel):
    """Jeden fakt w długotrwałej pamięci"""
    content:    str                          # treść faktu
    importance: float = 1.0                 # waga (0-1) – ważniejsze fakty są częściej przywoływane
    user_id:    str = "anonymous"
    session_id: str = "default"
    source:     str = "conversation"        # skąd pochodzi: 'conversation' | 'ingestion'
    created_at: datetime = Field(default_factory=datetime.utcnow)


class EntityMemory(BaseModel):
    """Encja (osoba, projekt, ticket) śledzona przez agenta"""
    name:        str                         # np. "Jan Kowalski", "Sprint 3", "PROJ-47"
    entity_type: Literal["person", "project", "ticket", "team", "other"]
    facts:       List[str] = []             # co wiemy o tej encji
    user_id:     str = "anonymous"
    updated_at:  datetime = Field(default_factory=datetime.utcnow)


# ============================================================
# CODE REVIEW
# ============================================================

class CodeIssue(BaseModel):
    file_path:   str
    line_number: Optional[int] = None
    severity:    Literal["critical", "warning", "info"]
    problem:     str                         # opis po ludzku
    fix:         str                         # poprawiony kod
    explanation: str                         # dlaczego to problem


class CodeReviewResult(BaseModel):
    pr_number: int
    pr_title:  str
    score:     int = Field(ge=0, le=100)    # 0-100
    issues:    List[CodeIssue] = []
    summary:   str


# ============================================================
# INGEST
# ============================================================

class IngestRequest(BaseModel):
    sources:    List[Literal["github", "notion", "jira", "linear", "slack"]] = ["github"]
    project_id: str = "default"
