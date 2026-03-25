"""
PAMIĘĆ ENCJI (Entity Memory)

Śledzi konkretne byty (encje) w rozmowie:
- Osoby:   "Jan Kowalski jest tech leadem, pracuje nad modułem płatności"
- Projekty: "TechCorp Q1 ma deadline 30 marca, używa React + FastAPI"
- Tickety:  "PROJ-47 blokuje release, czeka na review od 5 dni"

Jak to działa:
1. Po każdej wiadomości agent ekstraktuje encje przez LLM
2. Encje są zapisywane/aktualizowane w Supabase
3. Gdy użytkownik pyta o "Jan" lub "PROJ-47" → pobieramy wszystko co wiemy

To jest inspirowane ConversationEntityMemory z LangChain,
ale z własną implementacją która zapisuje do Supabase (trwale między sesjami).
"""

from langchain_anthropic import ChatAnthropic
from langchain_core.prompts import ChatPromptTemplate
from supabase import create_client
from typing import List, Dict, Optional
from datetime import datetime
import json

from models.schemas import settings, EntityMemory


# Prompt do ekstrakcji encji z wiadomości
# Używamy Haiku (najtańszy model) bo to proste zadanie klasyfikacyjne
ENTITY_EXTRACTION_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """Jesteś ekstrakatorem encji. Z poniższej wiadomości wyciągnij encje:
- osoby (imiona, nazwy użytkowników)
- projekty (nazwy projektów)
- tickety (numery: PROJ-123, ENG-42, Issue #47)
- zespoły (nazwy zespołów)

Zwróć TYLKO JSON w formacie:
{{
  "entities": [
    {{"name": "Jan Kowalski", "type": "person", "fact": "tech lead projektu TechCorp"}},
    {{"name": "PROJ-47", "type": "ticket", "fact": "blokuje release, czeka na review"}}
  ]
}}

Jeśli nie ma encji, zwróć: {{"entities": []}}"""),
    ("human", "Wiadomość: {message}"),
])


class EntityMemoryManager:
    def __init__(self):
        self._llm = ChatAnthropic(
            model="claude-haiku-4-5-20251001",
            api_key=settings.anthropic_api_key,
            temperature=0,
        )
        self._supabase = create_client(
            settings.supabase_url,
            settings.supabase_service_role_key,
        )
        # LCEL chain: prompt | llm → odpowiedź
        # Operator | (pipe) to właśnie LCEL – łączy kroki jak potoki Unix
        self._chain = ENTITY_EXTRACTION_PROMPT | self._llm

    async def extract_and_save(self, message: str, user_id: str) -> List[EntityMemory]:
        """
        Ekstraktuj encje z wiadomości i zapisz/zaktualizuj w bazie.

        To jest przykład LCEL w akcji:
        chain = prompt_template | llm
        result = await chain.ainvoke({"message": message})
        """
        # Wywołanie LCEL chain (ainvoke = async invoke)
        response = await self._chain.ainvoke({"message": message})

        # Parsowanie JSON z odpowiedzi
        try:
            content = response.content
            # Claude czasem dodaje tekst przed/po JSON – wyciągamy sam JSON
            start = content.find("{")
            end   = content.rfind("}") + 1
            data  = json.loads(content[start:end]) if start != -1 else {"entities": []}
        except (json.JSONDecodeError, ValueError):
            return []

        saved_entities = []
        for entity_data in data.get("entities", []):
            entity = await self._upsert_entity(
                name=        entity_data.get("name", ""),
                entity_type= entity_data.get("type", "other"),
                fact=        entity_data.get("fact", ""),
                user_id=     user_id,
            )
            if entity:
                saved_entities.append(entity)

        return saved_entities

    async def _upsert_entity(self, name: str, entity_type: str,
                              fact: str, user_id: str) -> Optional[EntityMemory]:
        """
        Insert or Update encji w bazie.
        Jeśli encja już istnieje – dodaj nowy fakt do jej listy.
        """
        if not name:
            return None

        # Sprawdź czy encja już istnieje
        existing = self._supabase.table("entities") \
            .select("*") \
            .eq("name", name) \
            .eq("user_id", user_id) \
            .execute()

        if existing.data:
            # Encja istnieje – dodaj nowy fakt jeśli go nie ma
            row   = existing.data[0]
            facts = row.get("facts", [])
            if fact and fact not in facts:
                facts.append(fact)
            self._supabase.table("entities") \
                .update({"facts": facts, "updated_at": datetime.utcnow().isoformat()}) \
                .eq("id", row["id"]) \
                .execute()
        else:
            # Nowa encja – utwórz rekord
            self._supabase.table("entities").insert({
                "name":        name,
                "entity_type": entity_type,
                "facts":       [fact] if fact else [],
                "user_id":     user_id,
                "updated_at":  datetime.utcnow().isoformat(),
            }).execute()

        return EntityMemory(
            name=        name,
            entity_type= entity_type,
            facts=       [fact] if fact else [],
            user_id=     user_id,
        )

    async def get_entity_context(self, query: str, user_id: str) -> str:
        """
        Pobierz fakty o encjach wspomnianych w zapytaniu.
        Używane do wzbogacenia kontekstu agenta.
        """
        # Prosta heurystyka: sprawdź które zapisane encje są wspomniane w query
        all_entities = self._supabase.table("entities") \
            .select("*") \
            .eq("user_id", user_id) \
            .execute()

        mentioned = []
        query_lower = query.lower()
        for row in (all_entities.data or []):
            if row["name"].lower() in query_lower:
                facts_text = "; ".join(row.get("facts", []))
                mentioned.append(f"- {row['name']} ({row['entity_type']}): {facts_text}")

        if not mentioned:
            return ""

        return "[Znane encje powiązane z zapytaniem:]\n" + "\n".join(mentioned)

    async def get_all_entities(self, user_id: str) -> List[EntityMemory]:
        """Pobierz wszystkie encje użytkownika (dla UI)."""
        result = self._supabase.table("entities") \
            .select("*") \
            .eq("user_id", user_id) \
            .order("updated_at", desc=True) \
            .execute()

        return [
            EntityMemory(
                name=        row["name"],
                entity_type= row["entity_type"],
                facts=       row.get("facts", []),
                user_id=     row["user_id"],
            )
            for row in (result.data or [])
        ]


# Singleton
entity_memory = EntityMemoryManager()
