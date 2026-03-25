"""
NARZĘDZIA PAMIĘCI – agent używa ich żeby zapisywać i przywoływać fakty

Poprzednia wersja: 3 narzędzia → 2 oddzielne klasy (LongTermMemory + EntityMemory)
Obecna wersja:    3 narzędzia → 1 klient Mem0 (wszystko w jednym)

Mem0 automatycznie obsługuje to co wcześniej pisaliśmy ręcznie:
- Ekstrakcję encji (osób, projektów, ticketów)
- Deduplicację (nie zapisuje dwa razy tego samego faktu)
- Merge powiązanych faktów

Kluczowa koncepcja: agent SAM DECYDUJE kiedy coś jest ważne.
Narzędzia to jego "ręce" do interakcji z pamięcią.
"""

from langchain_core.tools import tool
from memory.mem0_client import mem0

# Kontekst ustawiany przed każdym requestem (user_id, session_id)
_current_context: dict = {"user_id": "anonymous", "session_id": "default"}


def set_tool_context(user_id: str, session_id: str) -> None:
    """Ustaw kontekst dla narzędzi (wywołaj przed każdym requestem)."""
    _current_context["user_id"]    = user_id
    _current_context["session_id"] = session_id


# ============================================================
# @tool – dekorator LangChain który zamienia funkcję w narzędzie agenta
#
# LangChain używa:
# - nazwy funkcji → nazwa narzędzia (agent ją widzi)
# - docstringa     → opis co robi (agent decyduje na tej podstawie)
# - sygnatury      → parametry wejściowe (agent wie co podać)
# ============================================================

@tool
def save_to_memory(fact: str, importance: float = 1.0) -> str:
    """
    Zapisz ważny fakt do długotrwałej pamięci użytkownika przez Mem0.
    Używaj gdy dowiadujesz się czegoś istotnego o projekcie, osobach lub decyzjach.
    Mem0 automatycznie sprawdzi czy fakt już jest znany i zaktualizuje zamiast duplikować.
    Przykłady: 'Jan Kowalski jest tech leadem', 'Projekt używa React 18', 'Deadline to 30 marca'.
    """
    try:
        memory_id = mem0.save_fact_sync(
            fact=    fact,
            user_id= _current_context["user_id"],
        )
        return f"Zapamiętano przez Mem0: '{fact}' (id: {memory_id})"
    except Exception as e:
        return f"Błąd zapisu Mem0: {str(e)}"


@tool
def recall_from_memory(query: str) -> str:
    """
    Przywołaj fakty z długotrwałej pamięci Mem0 powiązane z zapytaniem.
    Używaj gdy potrzebujesz przypomnieć sobie zapamiętane informacje o projekcie,
    osobach lub poprzednich rozmowach. Mem0 wyszukuje przez semantic similarity.
    """
    try:
        memories = mem0.search_sync(
            query=   query,
            user_id= _current_context["user_id"],
            limit=   5,
        )
        if not memories:
            return "Mem0: Nie znaleziono powiązanych wspomnień."

        lines = ["Mem0 – znalezione wspomnienia:"]
        for i, mem in enumerate(memories, 1):
            text  = mem.get("memory", mem.get("text", str(mem)))
            score = mem.get("score", 0)
            score_str = f" [{score:.0%}]" if score else ""
            lines.append(f"{i}. {text}{score_str}")
        return "\n".join(lines)
    except Exception as e:
        return f"Błąd Mem0: {str(e)}"


@tool
def get_known_entities() -> str:
    """
    Pobierz wszystkie zapamiętane fakty i encje z Mem0.
    Mem0 automatycznie kategoryzuje fakty (osoby, projekty, decyzje).
    Używaj gdy chcesz sprawdzić co Meridian już wie o tym projekcie i osobach.
    """
    try:
        all_memories = mem0.get_all_sync(user_id=_current_context["user_id"])
        if not all_memories:
            return "Mem0: Brak zapamiętanych faktów. Możliwe że to pierwsza rozmowa."

        lines = ["Mem0 – wszystkie zapamiętane fakty:"]
        for i, mem in enumerate(all_memories[:20], 1):
            text = mem.get("memory", mem.get("text", str(mem)))
            lines.append(f"{i}. {text}")

        if len(all_memories) > 20:
            lines.append(f"... i {len(all_memories) - 20} więcej wspomnień.")

        return "\n".join(lines)
    except Exception as e:
        return f"Błąd Mem0: {str(e)}"
