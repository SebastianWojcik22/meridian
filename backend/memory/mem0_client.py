"""
MEM0 INTEGRATION – Zewnętrzny dostawca pamięci

Dlaczego Mem0 zamiast własnego pgvector?
- Nasza implementacja: ~350 linii, 3 klasy, własna ekstrakcja encji przez LLM,
  ręczna deduplicacja, osobne wywołania dla long_term + entity
- Mem0: ~80 linii, jedno API, automatyczna ekstrakcja + deduplicacja + merge

Co Mem0 robi pod spodem (identycznie jak nasza implementacja, tylko gotowe):
1. Dostaje wiadomości user/assistant
2. Wywołuje LLM żeby wyciągnąć ważne fakty ("Jan jest tech leadem")
3. Sprawdza przez cosine similarity czy już to wie (deduplicacja)
4. Jeśli zna podobny fakt – aktualizuje, zamiast duplikować
5. Przechowuje jako wektory + metadata (user_id, timestamps)

Dwa tryby:
- CLOUD (MEM0_API_KEY ustawiony): Mem0 Platform, trwałe, managed, free tier
- LOCAL (brak klucza): self-hosted, OpenAI + qdrant in-memory, dane giną przy restarcie

Docs: https://docs.mem0.ai
"""

import asyncio
import os
from typing import Optional
from models.schemas import settings


class Mem0Manager:
    def __init__(self):
        mem0_api_key = os.getenv("MEM0_API_KEY", "")

        if mem0_api_key:
            # --------------------------------------------------------
            # TRYB CLOUD: Mem0 Platform (app.mem0.ai)
            #
            # MemoryClient to klient do zarządzanego serwisu Mem0.
            # Dane są trwałe, free tier = 1000 operacji/mies.
            # Pamięć działa jak zewnętrzna baza – przeżywa restarty.
            # --------------------------------------------------------
            from mem0 import MemoryClient
            self._client = MemoryClient(api_key=mem0_api_key)
            self._mode = "cloud"
        else:
            # --------------------------------------------------------
            # TRYB LOCAL: Self-hosted, używa naszego OpenAI API key
            #
            # Memory() to lokalna instancja Mem0.
            # Vector store: qdrant in-memory (no persistence).
            # Dobry do development i demo – nie wymaga dodatkowego klucza.
            # --------------------------------------------------------
            from mem0 import Memory
            self._client = Memory.from_config({
                "llm": {
                    "provider": "openai",
                    "config": {
                        "model":   "gpt-4o-mini",   # tańszy model do ekstrakcji faktów
                        "api_key": settings.openai_api_key,
                    }
                },
                "embedder": {
                    "provider": "openai",
                    "config": {
                        "model":   "text-embedding-3-small",
                        "api_key": settings.openai_api_key,
                    }
                },
            })
            self._mode = "local"

    # ----------------------------------------------------------------
    # ZAPIS: dodaj wymianę user/AI do pamięci
    # Mem0 sam decyduje co zapamiętać (przez LLM extraction)
    # ----------------------------------------------------------------

    def add_exchange_sync(self, human: str, ai: str, user_id: str) -> None:
        """
        Zapisz wymianę user/AI.

        Mem0 przetwarza ją przez LLM i wyciąga istotne fakty.
        Jeśli fakt już istnieje – nie duplikuje, tylko aktualizuje.

        Przykład:
        human="Jan Kowalski jest nowym tech leadem"
        → Mem0 wyciąga: {"memory": "Jan Kowalski is the new tech lead"}
        → Sprawdza czy już istnieje podobny fakt
        → Jeśli tak: merge; jeśli nie: dodaje nowy
        """
        messages = [
            {"role": "user",      "content": human},
            {"role": "assistant", "content": ai},
        ]
        self._client.add(messages, user_id=user_id)

    async def add_exchange(self, human: str, ai: str, user_id: str) -> None:
        """Async wrapper – nie blokuje event loop FastAPI."""
        await asyncio.to_thread(self.add_exchange_sync, human, ai, user_id)

    # ----------------------------------------------------------------
    # WYSZUKIWANIE: semantic search po wspomnieniach
    # ----------------------------------------------------------------

    def search_sync(self, query: str, user_id: str, limit: int = 5) -> list:
        """
        Wyszukaj wspomnienia podobne do zapytania (cosine similarity).

        Mem0 zamienia query na wektor i porównuje ze wszystkimi wspomnieniami
        użytkownika. Zwraca top-N najbardziej pasujących.

        Zwraca: [{"memory": "...", "score": 0.92, "id": "..."}, ...]
        """
        results = self._client.search(query, user_id=user_id, limit=limit)
        # API cloud zwraca {"results": [...]} lub listę (local mode)
        if isinstance(results, dict):
            return results.get("results", [])
        return results or []

    async def search(self, query: str, user_id: str, limit: int = 5) -> list:
        """Async wrapper dla search_sync."""
        return await asyncio.to_thread(self.search_sync, query, user_id, limit)

    # ----------------------------------------------------------------
    # POBIERANIE WSZYSTKICH: dla UI (zakładka Pamięć AI)
    # ----------------------------------------------------------------

    def get_all_sync(self, user_id: str) -> list:
        """Pobierz wszystkie wspomnienia użytkownika."""
        results = self._client.get_all(user_id=user_id)
        if isinstance(results, dict):
            return results.get("results", [])
        return results or []

    async def get_all(self, user_id: str) -> list:
        """Async wrapper dla get_all_sync."""
        return await asyncio.to_thread(self.get_all_sync, user_id)

    # ----------------------------------------------------------------
    # BEZPOŚREDNI ZAPIS FAKTU: dla narzędzia agenta save_to_memory
    # ----------------------------------------------------------------

    def save_fact_sync(self, fact: str, user_id: str) -> str:
        """
        Zapisz jeden fakt bezpośrednio (wywołane przez narzędzie agenta).

        Agent sam decyduje co jest ważne i wywołuje to narzędzie.
        Mem0 traktuje to jak user message z faktami do zapamiętania.
        """
        messages = [{"role": "user", "content": fact}]
        result = self._client.add(messages, user_id=user_id)
        if isinstance(result, dict) and result.get("results"):
            return result["results"][0].get("id", "saved")
        return "saved"

    # ----------------------------------------------------------------
    # FORMAT DO PROMPTU: konwertuje wspomnienia na tekst dla agenta
    # ----------------------------------------------------------------

    async def format_for_prompt(self, query: str, user_id: str) -> str:
        """
        Pobierz wspomnienia powiązane z pytaniem i sformatuj jako kontekst.
        Ten tekst jest wstrzykiwany do systemowego promptu agenta.
        """
        memories = await self.search(query, user_id)
        if not memories:
            return "Brak wcześniejszych wspomnień."

        lines = ["[Fakty z długotrwałej pamięci (Mem0):]"]
        for i, mem in enumerate(memories, 1):
            text  = mem.get("memory", mem.get("text", str(mem)))
            score = mem.get("score", 0)
            score_str = f" ({score:.0%} relevance)" if score else ""
            lines.append(f"{i}. {text}{score_str}")

        return "\n".join(lines)

    @property
    def mode(self) -> str:
        """Zwróć aktywny tryb: 'cloud' lub 'local'."""
        return self._mode


# ----------------------------------------------------------------
# SINGLETON – jeden klient na cały proces
# Importuj go w innych modułach: from memory.mem0_client import mem0
# ----------------------------------------------------------------
mem0 = Mem0Manager()
