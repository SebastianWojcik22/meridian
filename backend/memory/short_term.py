"""
PAMIĘĆ KRÓTKOTRWAŁA (Short-Term Memory)

W LangChain 1.x legacy memory classes (ConversationBufferWindowMemory)
zostały przeniesione do langchain-classic. Nowoczesne podejście:
InMemoryChatMessageHistory z langchain_core.

Zasada działania:
- Każda sesja ma swoją historię wiadomości w pamięci RAM
- Przechowujemy max K ostatnich par (user + AI)
- Po zamknięciu serwera pamięć znika (to właśnie krótkotrwała)

Analogia: post-it na monitorze – szybkie, ale po wyjściu z biura znika.
"""

from langchain_core.chat_history import InMemoryChatMessageHistory
from langchain_core.messages import HumanMessage, AIMessage, BaseMessage
from typing import Dict, List
import threading


class ShortTermMemoryManager:
    """
    Manager sesji – każda sesja ma własną historię.

    Dlaczego Dict[str, InMemoryChatMessageHistory]?
    Każdy użytkownik ma inne session_id. Gdybyśmy mieli jedną historię
    dla wszystkich, Janek widziałby rozmowy Piotra.
    """

    def __init__(self, max_messages: int = 20):
        # session_id → historia wiadomości
        self._histories: Dict[str, InMemoryChatMessageHistory] = {}
        self._max_messages = max_messages   # max wiadomości na sesję (10 par = 20 msg)
        self._lock = threading.Lock()       # thread-safety przy wielu requestach

    def get_or_create(self, session_id: str) -> InMemoryChatMessageHistory:
        """Pobierz istniejącą historię lub stwórz nową."""
        with self._lock:
            if session_id not in self._histories:
                self._histories[session_id] = InMemoryChatMessageHistory()
            return self._histories[session_id]

    def add_exchange(self, session_id: str, human: str, ai: str) -> None:
        """Zapisz parę pytanie-odpowiedź. Przytnij jeśli za długo."""
        history = self.get_or_create(session_id)
        history.add_user_message(human)
        history.add_ai_message(ai)

        # Ogranicz do max_messages (usuń najstarsze)
        msgs = history.messages
        if len(msgs) > self._max_messages:
            # Zostawiamy tylko ostatnie max_messages
            history.messages = msgs[-self._max_messages:]

    def get_history(self, session_id: str) -> List[BaseMessage]:
        """Pobierz historię jako listę wiadomości LangChain."""
        return self.get_or_create(session_id).messages

    def get_history_as_text(self, session_id: str) -> str:
        """Pobierz historię jako czytelny tekst dla promptu."""
        messages = self.get_history(session_id)
        if not messages:
            return "Brak historii rozmowy w tej sesji."

        lines = []
        for msg in messages:
            if isinstance(msg, HumanMessage):
                lines.append(f"Uzytkownik: {msg.content}")
            elif isinstance(msg, AIMessage):
                lines.append(f"Meridian: {msg.content}")
        return "\n".join(lines)

    def clear_session(self, session_id: str) -> None:
        """Wyczyść pamięć sesji (użytkownik kliknie 'Nowa rozmowa')."""
        with self._lock:
            if session_id in self._histories:
                self._histories[session_id].clear()

    def get_active_sessions(self) -> List[str]:
        """Lista aktywnych sesji – do debugowania."""
        return list(self._histories.keys())

    def get_session_stats(self, session_id: str) -> dict:
        """Statystyki sesji – ile wiadomości, od kiedy."""
        history = self.get_or_create(session_id)
        return {
            "session_id":    session_id,
            "message_count": len(history.messages),
            "max_messages":  self._max_messages,
        }


# Singleton – jedna instancja dla całej aplikacji
short_term_memory = ShortTermMemoryManager(max_messages=20)
