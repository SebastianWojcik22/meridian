"""
ANALYSIS CHAIN – LCEL pipeline do analizy projektu

Demonstracja LCEL (LangChain Expression Language):

Operator | (pipe) łączy komponenty od lewej do prawej.
Każdy komponent przyjmuje dict i zwraca dict lub string.

Przepływ danych:
input_dict → prompt_template → formatted_prompt → llm → ai_message → output_parser → string

Analogia programistyczna:
  LCEL:    prompt | llm | parser
  Jest jak: parser(llm(prompt.format(**input)))
  Ale: lazy evaluation, streaming, równoległość – wszystko za darmo
"""

from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser, JsonOutputParser
from langchain_core.runnables import RunnablePassthrough, RunnableParallel, RunnableLambda
from langchain_anthropic import ChatAnthropic
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field
from typing import List
import json

from models.schemas import settings


# ============================================================
# MODEL
# ============================================================

llm = ChatAnthropic(
    model="claude-sonnet-4-6",
    api_key=settings.anthropic_api_key,
    temperature=0.1,
    max_tokens=2048,
)

# StrOutputParser: wyciąga czysty string z AIMessage
# Bez niego dostałbyś obiekt AIMessage(content="...") zamiast "..."
str_parser = StrOutputParser()


# ============================================================
# ANALYSIS CHAIN
# Analizuje dane projektu i odpowiada na pytanie użytkownika
#
# ChatPromptTemplate.from_messages() – tworzy prompt z kilku wiadomości
# {zmienna} – placeholder wypełniany przy wywołaniu chain
# ============================================================

ANALYSIS_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """Jesteś senior PM i analitykiem projektów IT z 10-letnim doświadczeniem.
Analizujesz dane z rzeczywistych narzędzi (GitHub, Jira, Notion) i dajesz konkretne,
pomocne odpowiedzi.

Reguły:
- Odpowiadaj konkretnie, bez ogólników
- Cytuj dane źródłowe (np. "wg GitHub Issue #47")
- Jeśli czegoś nie wiesz – powiedz wprost
- Pisz po polsku, zrozumiale dla nietech
- Zakończ konkretnymi next steps jeśli są potrzebne

PAMIĘĆ DŁUGOTRWAŁA (fakty z poprzednich rozmów):
{long_term_memory}

ZNANE ENCJE (osoby, projekty, tickety):
{entity_context}

HISTORIA ROZMOWY (bieżąca sesja):
{chat_history}"""),

    ("human", """PYTANIE: {query}

DANE Z PROJEKTU (pobrane przez narzędzia):
{project_data}"""),
])

# LCEL chain – czytaj od lewej do prawej:
# 1. ANALYSIS_PROMPT: wypełnia template zmiennymi
# 2. llm: wysyła do Claude, dostaje AIMessage
# 3. str_parser: wyciąga string z AIMessage
analysis_chain = ANALYSIS_PROMPT | llm | str_parser


# ============================================================
# CODE REVIEW CHAIN
# Analizuje kod i zwraca strukturyzowany wynik jako JSON
#
# JsonOutputParser: parsuje JSON z odpowiedzi LLM
# PydanticOutputParser: waliduje JSON przez Pydantic model
# ============================================================

class CodeIssueOutput(BaseModel):
    """Pydantic model dla jednego problemu w kodzie"""
    file_path:   str = Field(description="Ścieżka do pliku")
    severity:    str = Field(description="critical, warning, lub info")
    problem:     str = Field(description="Opis problemu po ludzku")
    fix:         str = Field(description="Poprawiony kod")
    explanation: str = Field(description="Dlaczego to problem i jak działa fix")


class CodeReviewOutput(BaseModel):
    """Pełny wynik code review"""
    issues:  List[CodeIssueOutput]
    score:   int   = Field(description="Wynik jakości 0-100")
    summary: str   = Field(description="Ogólne podsumowanie")


CODE_REVIEW_PROMPT = ChatPromptTemplate.from_messages([
    ("system", """Jesteś senior developerem robiącym code review.
Znajdź problemy w kodzie i wyjaśnij je ZROZUMIALE – jakbyś tłumaczył juniorowi.

Kryteria oceny:
- Bezpieczeństwo (klucze w kodzie, SQL injection, XSS)
- Obsługa błędów (brak try/catch, niezabezpieczone API calls)
- Null safety (możliwe NullPointerException / undefined is not a function)
- Logika biznesowa (edge cases, warunki brzegowe)
- Jakość kodu (nazewnictwo, złożoność, czytelność)

{format_instructions}"""),
    ("human", "Przeanalizuj ten kod:\n\n{code}"),
])

# JsonOutputParser automatycznie generuje format_instructions dla LLM
# i parsuje JSON z odpowiedzi do Pythonowego dict/Pydantic obiektu
json_parser = JsonOutputParser(pydantic_object=CodeReviewOutput)

code_review_chain = (
    CODE_REVIEW_PROMPT.partial(
        format_instructions=json_parser.get_format_instructions()
    )
    | llm
    | json_parser  # parsuje JSON → CodeReviewOutput
)


# ============================================================
# REPORT CHAIN
# Generuje różne typy raportów (weekly, sprint, risk, code_quality)
#
# RunnableParallel – wykonuje KILKA kroków RÓWNOLEGLE
# Zamiast: krok1 → krok2 → krok3 (sekwencyjnie)
# Mamy:    krok1 i krok2 i krok3 (równolegle → potem merge)
# ============================================================

REPORT_PROMPTS = {
    "weekly": """Wygeneruj tygodniowy raport PM. Zawrzyj:
1. Podsumowanie tygodnia (2-3 zdania)
2. Co zostało zrobione (lista bulletów)
3. Co jest w toku
4. Blokery i ryzyka
5. Sekcja Code Quality (jeśli są dane)
6. Plan na następny tydzień

Pisz po polsku, jasno. Raport jest dla zarządu – bez technicznego żargonu.""",

    "sprint": """Wygeneruj raport sprintu. Zawrzyj:
- Cel sprintu i jego realizację
- Velocity (story points)
- Co nie zostało ukończone i dlaczego
- Rekomendacje na następny sprint""",

    "risk": """Zidentyfikuj i opisz ryzyka projektu. Format:
- Poziom ryzyka (HIGH/MEDIUM/LOW)
- Opis ryzyka
- Prawdopodobieństwo (1-5)
- Wpływ (1-5)
- Rekomendowana akcja""",

    "code_quality": """Wygeneruj raport jakości kodu. Zawrzyj:
- Wynik jakości (0-100) z uzasadnieniem
- Top 3 najczęstsze problemy
- Trend (poprawia się / pogarsza)
- Konkretne rekomendacje dla zespołu""",
}

def make_report_chain(report_type: str):
    """
    Factory function – tworzy chain dla konkretnego typu raportu.
    Używamy factory bo każdy typ ma inny prompt, ale ta sama struktura.

    RunnablePassthrough() – przepuszcza input bez zmian (jak identity function)
    Przydatne gdy chcesz przekazać oryginalny input OBOK przetworzonego.
    """
    specific_instructions = REPORT_PROMPTS.get(report_type, REPORT_PROMPTS["weekly"])

    prompt = ChatPromptTemplate.from_messages([
        ("system", f"""Jesteś ekspertem PM. Generuj raporty na podstawie danych projektu.
{specific_instructions}"""),
        ("human", "Dane projektu:\n{project_data}\n\nDodatkowy kontekst:\n{context}"),
    ])

    return prompt | llm | str_parser


# Wszystkie typy raportów gotowe do użycia
report_chains = {
    report_type: make_report_chain(report_type)
    for report_type in ["weekly", "sprint", "risk", "code_quality"]
}
