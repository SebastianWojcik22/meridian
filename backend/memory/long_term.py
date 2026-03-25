"""
PAMIĘĆ DŁUGOTRWAŁA (Long-Term Memory)

Przechowuje ważne fakty MIĘDZY sesjami – zapisuje do Supabase (pgvector).
Gdy agent znajdzie ważną informację ("Ten projekt używa React 18",
"Jan jest tech leadem"), zapisuje ją jako embedding.

Przy następnym zapytaniu: szukamy faktów podobnych do pytania
i wstrzykujemy je do kontekstu agenta.

Analogia: to jest dysk twardy – wolniejszy niż RAM ale trwały.

Jak to działa technicznie:
1. Agent wywołuje narzędzie save_memory("Jan jest tech leadem")
2. Tekst jest zamieniany na wektor (1536 liczb) przez OpenAI
3. Wektor jest zapisywany w tabeli 'memories' w Supabase
4. Przy kolejnym pytaniu: szukamy 5 najbardziej podobnych wspomnień
5. Te wspomnienia są doklejane do promptu agenta
"""

from langchain_openai import OpenAIEmbeddings
from langchain_core.documents import Document
from supabase import create_client, Client
from typing import List, Optional
from datetime import datetime
import json

from models.schemas import settings, MemoryEntry


class LongTermMemoryManager:
    def __init__(self):
        # OpenAI do tworzenia embeddingów (wektorów)
        self._embeddings = OpenAIEmbeddings(
            model="text-embedding-3-small",
            api_key=settings.openai_api_key,
        )

        # Klient Supabase (używamy service role key – pełne uprawnienia)
        self._supabase: Client = create_client(
            settings.supabase_url,
            settings.supabase_service_role_key,
        )

    async def save(self, content: str, user_id: str = "anonymous",
                   session_id: str = "default", importance: float = 1.0) -> str:
        """
        Zapisz fakt do długotrwałej pamięci.

        Kroki:
        1. Zamień tekst na wektor (embedding)
        2. Zapisz do tabeli 'memories' w Supabase
        3. Zwróć ID zapisanego rekordu
        """
        # Krok 1: embedding
        # embed_query() zwraca listę 1536 float-ów
        vector = self._embeddings.embed_query(content)

        # Krok 2: zapis do Supabase
        result = self._supabase.table("memories").insert({
            "content":    content,
            "embedding":  vector,           # pgvector przechowuje jako float[]
            "user_id":    user_id,
            "session_id": session_id,
            "importance": importance,
            "created_at": datetime.utcnow().isoformat(),
        }).execute()

        return result.data[0]["id"] if result.data else ""

    async def recall(self, query: str, user_id: str = "anonymous",
                     limit: int = 5, threshold: float = 0.6) -> List[MemoryEntry]:
        """
        Przywołaj wspomnienia podobne do zapytania.

        Używamy cosine similarity (miara kąta między wektorami).
        threshold=0.6 oznacza: zwróć tylko fakty o podobieństwie > 60%.

        Kroki:
        1. Zamień zapytanie na wektor
        2. Znajdź najbliższe wektory w tabeli 'memories'
        3. Zwróć pasujące fakty
        """
        # Krok 1: embedding zapytania
        query_vector = self._embeddings.embed_query(query)

        # Krok 2: wyszukiwanie przez RPC (Remote Procedure Call)
        # Wywołujemy funkcję SQL którą zdefiniowaliśmy w schema.sql
        result = self._supabase.rpc("match_memories", {
            "query_embedding": query_vector,
            "match_threshold":  threshold,
            "match_count":      limit,
            "filter_user_id":   user_id,
        }).execute()

        # Krok 3: mapowanie wyników
        entries = []
        for row in (result.data or []):
            entries.append(MemoryEntry(
                content=    row["content"],
                importance= row.get("importance", 1.0),
                user_id=    row.get("user_id", user_id),
                session_id= row.get("session_id", ""),
            ))
        return entries

    async def format_for_prompt(self, query: str, user_id: str) -> str:
        """
        Pobierz wspomnienia i sformatuj je do wstrzyknięcia w prompt.
        Używane przez agenta przed każdą odpowiedzią.
        """
        memories = await self.recall(query, user_id)
        if not memories:
            return ""

        lines = ["[Fakty z długotrwałej pamięci o tym użytkowniku/projekcie:]"]
        for i, mem in enumerate(memories, 1):
            lines.append(f"{i}. {mem.content}")

        return "\n".join(lines)

    async def get_all(self, user_id: str, limit: int = 50) -> List[MemoryEntry]:
        """Pobierz wszystkie wspomnienia użytkownika (dla UI)."""
        result = self._supabase.table("memories") \
            .select("*") \
            .eq("user_id", user_id) \
            .order("created_at", desc=True) \
            .limit(limit) \
            .execute()

        return [
            MemoryEntry(
                content=    row["content"],
                importance= row.get("importance", 1.0),
                user_id=    row["user_id"],
                session_id= row.get("session_id", ""),
            )
            for row in (result.data or [])
        ]

    async def delete(self, memory_id: str) -> None:
        """Usuń konkretne wspomnienie (użytkownik może zarządzać pamięcią)."""
        self._supabase.table("memories").delete().eq("id", memory_id).execute()


# Singleton
long_term_memory = LongTermMemoryManager()
