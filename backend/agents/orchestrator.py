"""
LANGGRAPH ORCHESTRATOR – Supervisor Pattern

Architektura Supervisor:
- SUPERVISOR decyduje który agent ma odpowiedzieć
- Każdy AGENT ma dostęp do konkretnego zestawu narzędzi
- Agenci raportują wyniki z powrotem do supervisora
- Supervisor decyduje czy odpowiedź jest kompletna czy trzeba delegować dalej

Dlaczego Supervisor zamiast zwykłego agenta?
- Zwykły agent: jeden "mózg" z dostępem do wszystkich narzędzi
- Supervisor: specjalizacja – każdy agent jest ekspertem w swojej dziedzinie
- Lepsza jakość odpowiedzi, łatwiejsze debugowanie, łatwe rozszerzanie

W LangGraph 0.3+:
- StateGraph: graf z zachowaniem stanu między węzłami
- Annotation: definiuje strukturę stanu
- Command: sposób na komunikację między węzłami
"""

from langgraph.graph import StateGraph, START, END
from langgraph.prebuilt import create_react_agent
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import HumanMessage, AIMessage, SystemMessage, BaseMessage
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langgraph.graph.message import add_messages
from typing import Annotated, Literal, List, TypedDict, Optional
import json

from models.schemas import settings, ChatRequest, ChatResponse
from memory.short_term import short_term_memory
from memory.mem0_client import mem0
from agents.tools.memory_tools import (
    save_to_memory, recall_from_memory, get_known_entities, set_tool_context
)
from agents.tools.project_tools import (
    get_github_issues, get_github_pull_requests, review_pull_request,
    get_jira_sprint_status, get_jira_blockers, search_notion,
)


# ============================================================
# STAN GRAFU
#
# TypedDict definiuje strukturę stanu który przepływa przez węzły.
# Annotated[List[BaseMessage], add_messages] to specjalny reducer:
# zamiast nadpisywać listę, DODAJE nowe wiadomości do istniejącej.
# ============================================================

class MeridianState(TypedDict):
    messages:       Annotated[List[BaseMessage], add_messages]
    query:          str                    # oryginalne pytanie użytkownika
    session_id:     str
    user_id:        str
    long_term_ctx:  str                    # fakty z długotrwałej pamięci
    entity_ctx:     str                    # kontekst encji
    chat_history:   str                    # historia bieżącej sesji
    agent_type:     str                    # który agent obsłuży: "project" | "code" | "memory"
    final_response: str                    # gotowa odpowiedź
    is_demo:        bool


# ============================================================
# MODEL AI
# ============================================================

llm = ChatAnthropic(
    model="claude-sonnet-4-6",
    api_key=settings.anthropic_api_key,
    temperature=0,
)

llm_haiku = ChatAnthropic(
    model="claude-haiku-4-5-20251001",
    api_key=settings.anthropic_api_key,
    temperature=0,
)


# ============================================================
# WĘZEŁ 1: MEMORY LOADER
# Ładuje kontekst z pamięci przed każdym zapytaniem
# ============================================================

async def memory_loader_node(state: MeridianState) -> dict:
    """
    Przed odpowiedzią: załaduj co wiemy o użytkowniku i projekcie.

    Kroki:
    1. Pobierz historię bieżącej sesji (krótkotrwała pamięć)
    2. Pobierz powiązane fakty z długotrwałej pamięci
    3. Pobierz kontekst encji (osoby, projekty, tickety)

    Wszystko to trafi do promptu agenta jako dodatkowy kontekst.
    """
    query      = state["query"]
    session_id = state["session_id"]
    user_id    = state["user_id"]

    # Pamięć krótkotrwała – historia bieżącej sesji
    chat_history = short_term_memory.get_history_as_text(session_id)

    if state.get("is_demo"):
        # W trybie demo zwracamy przykładowe dane
        return {
            "chat_history":  chat_history,
            "long_term_ctx": "• Ten projekt to demo Meridian\n• Użytkownik testuje funkcje AI",
            "entity_ctx":    "• TechCorp Q1 (project): Sprint 3 w toku, deadline 30 marca",
        }

    # Mem0: jedno wywołanie zamiast dwóch (long_term + entity)
    # Mem0 automatycznie wyszukuje zarówno fakty jak i encje
    long_term_ctx = await mem0.format_for_prompt(query, user_id)

    return {
        "chat_history":  chat_history,
        "long_term_ctx": long_term_ctx,
        "entity_ctx":    "",   # Mem0 łączy encje z faktami – nie potrzebujemy osobno
    }


# ============================================================
# WĘZEŁ 2: SUPERVISOR
# Decyduje który agent ma obsłużyć zapytanie
# ============================================================

SUPERVISOR_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """Jesteś supervisorem systemu Meridian. Twoja jedyna rola to
zdecydować który wyspecjalizowany agent powinien obsłużyć zapytanie.

Dostępni agenci:
- "project":  pytania o status projektu, sprinty, issues, Jira, Notion, ryzyka, raporty
- "code":     pytania o kod, Pull Requesty, code review, błędy techniczne, PR-y
- "memory":   pytania o poprzednie rozmowy, zapamiętane fakty, znane osoby/projekty
- "general":  ogólne pytania, small talk, wyjaśnienia jak działa Meridian

Odpowiedz TYLKO jednym słowem: project, code, memory, lub general."""),
    ("human", "Zapytanie: {query}"),
])

supervisor_chain = SUPERVISOR_PROMPT | llm_haiku | StrOutputParser()

async def supervisor_node(state: MeridianState) -> dict:
    """Zdecyduj który agent obsłuży zapytanie."""
    decision = await supervisor_chain.ainvoke({"query": state["query"]})

    # Czyść odpowiedź (Claude może dodać spację lub cudzysłów)
    agent_type = decision.strip().lower().strip('"\'')
    if agent_type not in {"project", "code", "memory", "general"}:
        agent_type = "project"  # fallback

    return {"agent_type": agent_type}


# ============================================================
# WĘZEŁ 3A: PROJECT AGENT
# ReAct agent (Reason + Act) z narzędziami projektowymi
#
# create_react_agent() to gotowy preset LangGraph:
# - Agent myśli (Reason): "Potrzebuję danych z Jira"
# - Agent działa (Act): wywołuje get_jira_sprint_status()
# - Agent obserwuje wynik i decyduje co dalej
# - Pętla trwa aż agent uzna że ma wystarczające informacje
# ============================================================

PROJECT_SYSTEM_PROMPT = """Jesteś specjalistycznym agentem PM systemu Meridian.
Masz dostęp do narzędzi: GitHub Issues, GitHub PRs, Jira Sprint, Jira Blockers, Notion Search,
oraz narzędzi pamięci: Save Memory, Recall Memory, Get Entities.

Gdy dowiesz się czegoś ważnego o projekcie lub osobach – użyj save_to_memory.
Odpowiadaj konkretnie i po ludzku. Cytuj dane źródłowe.

KONTEKST PAMIĘCI:
{long_term_ctx}

ZNANE ENCJE:
{entity_ctx}

HISTORIA ROZMOWY:
{chat_history}"""

# Narzędzia dostępne dla Project Agenta
project_tools = [
    get_github_issues,
    get_github_pull_requests,
    get_jira_sprint_status,
    get_jira_blockers,
    search_notion,
    save_to_memory,
    recall_from_memory,
    get_known_entities,
]

# Narzędzia dla Code Review Agenta
code_tools = [
    get_github_pull_requests,
    review_pull_request,
    save_to_memory,
    recall_from_memory,
]

# create_react_agent() z LangGraph prebuilt
# Tworzy pełny ReAct agent z automatyczną pętlą Reason-Act-Observe
project_agent = create_react_agent(
    model=llm,
    tools=project_tools,
    prompt=PROJECT_SYSTEM_PROMPT,
)

code_agent = create_react_agent(
    model=llm,
    tools=code_tools,
    prompt="""Jesteś senior developerem specjalizującym się w code review.
Analizujesz Pull Requesty i wyjaśniasz problemy w kodzie zrozumiale.
Dla każdego problemu podajesz: co jest nie tak, jak naprawić, dlaczego to ważne.

KONTEKST:
{long_term_ctx}
{chat_history}""",
)

async def project_agent_node(state: MeridianState) -> dict:
    """Uruchom Project Agenta z pełnym kontekstem pamięci."""
    # Ustaw kontekst dla narzędzi pamięci
    set_tool_context(state["user_id"], state["session_id"])

    # Przygotuj wiadomość z pełnym kontekstem
    system_msg = SystemMessage(content=PROJECT_SYSTEM_PROMPT.format(
        long_term_ctx=state.get("long_term_ctx", ""),
        entity_ctx=   state.get("entity_ctx", ""),
        chat_history= state.get("chat_history", ""),
    ))
    human_msg = HumanMessage(content=state["query"])

    # Wywołaj ReAct agenta
    result = await project_agent.ainvoke({
        "messages": [system_msg, human_msg]
    })

    # Ostatnia wiadomość to odpowiedź agenta
    last_msg = result["messages"][-1]
    response = last_msg.content if isinstance(last_msg.content, str) else str(last_msg.content)

    return {
        "final_response": response,
        "messages":       [AIMessage(content=response)],
    }

async def code_agent_node(state: MeridianState) -> dict:
    """Uruchom Code Review Agenta."""
    set_tool_context(state["user_id"], state["session_id"])

    system_msg = SystemMessage(content=f"""Jesteś senior developerem.
KONTEKST: {state.get('long_term_ctx', '')}
HISTORIA: {state.get('chat_history', '')}""")
    human_msg = HumanMessage(content=state["query"])

    result = await code_agent.ainvoke({"messages": [system_msg, human_msg]})

    last_msg = result["messages"][-1]
    response = last_msg.content if isinstance(last_msg.content, str) else str(last_msg.content)

    return {"final_response": response, "messages": [AIMessage(content=response)]}


# ============================================================
# WĘZEŁ 3B: MEMORY AGENT – odpowiada na pytania o pamięć
# ============================================================

MEMORY_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """Jesteś agrentem zarządzającym pamięcią systemu Meridian.
Odpowiadaj na pytania o to co Meridian pamięta: poprzednie rozmowy, zapamiętane fakty, znane osoby.

DŁUGOTRWAŁA PAMIĘĆ:
{long_term_ctx}

ZNANE ENCJE:
{entity_ctx}

HISTORIA BIEŻĄCEJ SESJI:
{chat_history}"""),
    ("human", "{query}"),
])

memory_chain = MEMORY_PROMPT | llm | StrOutputParser()

async def memory_agent_node(state: MeridianState) -> dict:
    """Odpowiedz na pytania o zawartość pamięci."""
    response = await memory_chain.ainvoke({
        "query":         state["query"],
        "long_term_ctx": state.get("long_term_ctx", "Brak wspomnień."),
        "entity_ctx":    state.get("entity_ctx", "Brak encji."),
        "chat_history":  state.get("chat_history", "Brak historii."),
    })
    return {"final_response": response, "messages": [AIMessage(content=response)]}


# ============================================================
# WĘZEŁ 3C: GENERAL AGENT – ogólne pytania
# ============================================================

GENERAL_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """Jesteś Meridian – asystentem PM i code review.
Odpowiadaj na ogólne pytania, tłumacz jak działasz, pomagaj użytkownikom.
Bądź pomocny i konkretny. Pisz po polsku.

Historia: {chat_history}"""),
    ("human", "{query}"),
])

general_chain = GENERAL_PROMPT | llm | StrOutputParser()

async def general_agent_node(state: MeridianState) -> dict:
    response = await general_chain.ainvoke({
        "query":        state["query"],
        "chat_history": state.get("chat_history", ""),
    })
    return {"final_response": response, "messages": [AIMessage(content=response)]}


# ============================================================
# WĘZEŁ 4: MEMORY SAVER
# Zapisuje wynik rozmowy do pamięci (krótko i długotrwałej)
# ============================================================

async def memory_saver_node(state: MeridianState) -> dict:
    """
    Po odpowiedzi: zapisz rozmowę do pamięci.

    Krótkotrwała: zawsze (ostatnie 10 wiadomości w sesji)
    Długotrwała: tylko jeśli AI uznało coś za ważne (przez save_to_memory tool)
    Encje: ekstraktuj z odpowiedzi AI
    """
    query    = state["query"]
    response = state.get("final_response", "")

    # 1. Zapisz do pamięci krótkotrwałej (zawsze)
    short_term_memory.add_exchange(
        session_id=state["session_id"],
        human=query,
        ai=response,
    )

    # 2. Zapisz wymianę do Mem0 (jeśli nie demo)
    # Mem0 automatycznie ekstraktuje fakty i encje z tej wymiany
    if not state.get("is_demo"):
        await mem0.add_exchange(
            human=   query,
            ai=      response,
            user_id= state["user_id"],
        )

    return {}


# ============================================================
# ROUTING – decyduje do którego agenta iść
# ============================================================

def route_to_agent(state: MeridianState) -> Literal["project_agent", "code_agent", "memory_agent", "general_agent"]:
    """
    Conditional edge – zwraca nazwę następnego węzła.
    LangGraph używa tej funkcji żeby zdecydować którą ścieżką iść.
    """
    agent_type = state.get("agent_type", "project")
    routes = {
        "project": "project_agent",
        "code":    "code_agent",
        "memory":  "memory_agent",
        "general": "general_agent",
    }
    return routes.get(agent_type, "project_agent")


# ============================================================
# BUDOWANIE GRAFU
# ============================================================

def build_graph():
    """
    Zbuduj i skompiluj graf LangGraph.

    Przepływ:
    START → memory_loader → supervisor → [routing] →
    → project_agent lub code_agent lub memory_agent lub general_agent →
    → memory_saver → END
    """
    graph = StateGraph(MeridianState)

    # Dodaj węzły
    graph.add_node("memory_loader",  memory_loader_node)
    graph.add_node("supervisor",     supervisor_node)
    graph.add_node("project_agent",  project_agent_node)
    graph.add_node("code_agent",     code_agent_node)
    graph.add_node("memory_agent",   memory_agent_node)
    graph.add_node("general_agent",  general_agent_node)
    graph.add_node("memory_saver",   memory_saver_node)

    # Stałe krawędzie (zawsze idą tą ścieżką)
    graph.add_edge(START,            "memory_loader")
    graph.add_edge("memory_loader",  "supervisor")

    # Warunkowa krawędź: supervisor → jeden z 4 agentów
    graph.add_conditional_edges(
        "supervisor",
        route_to_agent,
        {
            "project_agent": "project_agent",
            "code_agent":    "code_agent",
            "memory_agent":  "memory_agent",
            "general_agent": "general_agent",
        }
    )

    # Wszyscy agenci → memory_saver → END
    for agent in ["project_agent", "code_agent", "memory_agent", "general_agent"]:
        graph.add_edge(agent, "memory_saver")

    graph.add_edge("memory_saver", END)

    return graph.compile()


# Singleton
_graph = None

def get_graph():
    global _graph
    if _graph is None:
        _graph = build_graph()
    return _graph


# ============================================================
# GŁÓWNA FUNKCJA – wywołana przez FastAPI endpoint
# ============================================================

async def run_agent(request: ChatRequest) -> ChatResponse:
    """Uruchom agenta i zwróć odpowiedź."""
    graph = get_graph()

    result = await graph.ainvoke({
        "messages":       [HumanMessage(content=request.query)],
        "query":          request.query,
        "session_id":     request.session_id,
        "user_id":        request.user_id,
        "long_term_ctx":  "",
        "entity_ctx":     "",
        "chat_history":   "",
        "agent_type":     "",
        "final_response": "",
        "is_demo":        request.is_demo,
    })

    return ChatResponse(
        message=        result.get("final_response", "Brak odpowiedzi"),
        memory_used=    [],   # TODO: zbierać z memory_loader
        entities_found= [],   # TODO: zbierać z memory_saver
        agent_steps=    [],   # LangSmith tracing zbiera to automatycznie
    )
