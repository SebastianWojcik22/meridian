'use client'

import { useState, useRef, useEffect } from 'react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Badge } from '@/components/ui/badge'
import { Send, Bot, User, BookOpen, Loader2 } from 'lucide-react'
import type { ChatMessage, Document } from '@/types'

// Gotowe pytania do kliknięcia – rekruter może od razu przetestować
const SUGGESTED_QUERIES = [
  'Co blokuje aktualny sprint?',
  'Jakie są główne ryzyka projektu?',
  'Podsumuj status projektu',
  'Które PR-y czekają najdłużej na review?',
  'Wygeneruj weekly report',
]

interface Props {
  isDemoMode: boolean
}

export function ChatPanel({ isDemoMode }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: '0',
      role: 'assistant',
      content: isDemoMode
        ? 'Cześć! Jestem Meridian. Widzę projekt **TechCorp Q1** z danymi z GitHub, Jira i Notion. Możesz mnie zapytać o co chcesz – status sprintu, ryzyka, czy code review. Kliknij jedno z sugerowanych pytań lub napisz własne!'
        : 'Cześć! Jestem Meridian. Połącz swoje źródła danych (GitHub, Jira, Notion) i zacznij pytać o projekt.',
      createdAt: new Date().toISOString(),
    },
  ])
  const [input, setInput]     = useState('')
  const [loading, setLoading] = useState(false)
  const bottomRef             = useRef<HTMLDivElement>(null)

  // Auto-scroll do dołu po każdej nowej wiadomości
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function sendMessage(query: string) {
    if (!query.trim() || loading) return

    const userMessage: ChatMessage = {
      id:        crypto.randomUUID(),
      role:      'user',
      content:   query,
      createdAt: new Date().toISOString(),
    }

    setMessages(prev => [...prev, userMessage])
    setInput('')
    setLoading(true)

    try {
      const res = await fetch('/api/chat', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ query, isDemoMode }),
      })

      const data = await res.json()

      const assistantMessage: ChatMessage = {
        id:        crypto.randomUUID(),
        role:      'assistant',
        content:   data.message,
        sources:   data.sources,
        createdAt: new Date().toISOString(),
      }

      setMessages(prev => [...prev, assistantMessage])
    } catch {
      setMessages(prev => [...prev, {
        id:        crypto.randomUUID(),
        role:      'assistant',
        content:   'Przepraszam, wystąpił błąd. Sprawdź czy API keys są poprawnie skonfigurowane.',
        createdAt: new Date().toISOString(),
      }])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-200px)]">

      {/* Wiadomości */}
      <ScrollArea className="flex-1 pr-4">
        <div className="space-y-4 pb-4">
          {messages.map(msg => (
            <MessageBubble key={msg.id} message={msg} />
          ))}
          {loading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* Sugestie pytań */}
      <div className="flex gap-2 flex-wrap py-3 border-t border-zinc-800">
        {SUGGESTED_QUERIES.map(q => (
          <button
            key={q}
            onClick={() => sendMessage(q)}
            disabled={loading}
            className="text-xs px-3 py-1.5 rounded-full border border-zinc-700 text-zinc-400 hover:border-violet-500 hover:text-violet-400 transition-colors disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Input */}
      <div className="flex gap-2 pt-2">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.shiftKey && sendMessage(input)}
          placeholder="Zapytaj o projekt... (np. 'Co blokuje sprint?')"
          disabled={loading}
          className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500 disabled:opacity-50"
        />
        <button
          onClick={() => sendMessage(input)}
          disabled={loading || !input.trim()}
          className="bg-violet-600 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg px-4 py-3 transition-colors"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </div>
    </div>
  )
}

// ------ Komponent: bańka wiadomości ------

function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user'

  return (
    <div className={`flex gap-3 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
        isUser ? 'bg-zinc-700' : 'bg-violet-600'
      }`}>
        {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
      </div>

      <div className={`max-w-[75%] ${isUser ? 'items-end' : 'items-start'} flex flex-col gap-1`}>
        <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
          isUser
            ? 'bg-violet-600 text-white rounded-tr-sm'
            : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-tl-sm'
        }`}>
          {message.content}
        </div>

        {/* Źródła (dokumenty użyte do odpowiedzi) */}
        {message.sources && message.sources.length > 0 && (
          <div className="flex gap-1 flex-wrap mt-1">
            <BookOpen className="w-3 h-3 text-zinc-500 mt-0.5" />
            {message.sources.slice(0, 3).map((src, i) => (
              <Badge key={i} variant="secondary" className="text-xs bg-zinc-800 text-zinc-400 py-0">
                {src.source.toUpperCase()} {Math.round((src.similarity ?? 0) * 100)}%
              </Badge>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ------ Komponent: animacja "pisze..." ------

function TypingIndicator() {
  return (
    <div className="flex gap-3">
      <div className="w-8 h-8 rounded-full bg-violet-600 flex items-center justify-center">
        <Bot className="w-4 h-4" />
      </div>
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl rounded-tl-sm px-4 py-3">
        <div className="flex gap-1 items-center">
          {[0, 1, 2].map(i => (
            <div
              key={i}
              className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce"
              style={{ animationDelay: `${i * 0.15}s` }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
