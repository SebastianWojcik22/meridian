'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Brain, Clock, Database, User, Tag, RefreshCw, Trash2 } from 'lucide-react'

interface Memory { content: string; importance: number }
interface Entity  { name: string; type: string; facts: string[] }

const DEMO_MEMORIES: Memory[] = [
  { content: "Projekt TechCorp Q1 ma deadline 30 marca 2026", importance: 1.0 },
  { content: "Jan Kowalski jest tech leadem zespołu backendowego", importance: 0.9 },
  { content: "Używamy React 18 + FastAPI + PostgreSQL w tym projekcie", importance: 0.8 },
  { content: "Sprint 3 skupia się na module płatności (Stripe)", importance: 0.9 },
  { content: "Użytkownik preferuje krótkie, konkretne odpowiedzi bez żargonu", importance: 0.7 },
]

const DEMO_ENTITIES: Entity[] = [
  { name: "Jan Kowalski", type: "person",  facts: ["tech lead backendu", "pracuje nad modułem płatności"] },
  { name: "TechCorp Q1",  type: "project", facts: ["deadline 30 marca", "sprint 3 w toku", "React + FastAPI"] },
  { name: "PROJ-47",      type: "ticket",  facts: ["integracja Stripe", "czeka na code review od 5 dni"] },
  { name: "Sprint 3",     type: "project", facts: ["cel: moduł płatności", "42 story points"] },
]

const ENTITY_COLORS: Record<string, string> = {
  person:  "bg-blue-500/20 text-blue-400 border-blue-500/30",
  project: "bg-violet-500/20 text-violet-400 border-violet-500/30",
  ticket:  "bg-amber-500/20 text-amber-400 border-amber-500/30",
  team:    "bg-green-500/20 text-green-400 border-green-500/30",
  other:   "bg-zinc-500/20 text-zinc-400 border-zinc-500/30",
}

interface Props { isDemoMode: boolean; userId?: string }

export function MemoryPanel({ isDemoMode, userId = "anonymous" }: Props) {
  const [memories,  setMemories]  = useState<Memory[]>([])
  const [entities,  setEntities]  = useState<Entity[]>([])
  const [loading,   setLoading]   = useState(true)
  const [activeTab, setActiveTab] = useState<'long_term' | 'entities'>('long_term')

  useEffect(() => { fetchMemory() }, [isDemoMode, userId])

  async function fetchMemory() {
    setLoading(true)
    if (isDemoMode) {
      await new Promise(r => setTimeout(r, 500))
      setMemories(DEMO_MEMORIES)
      setEntities(DEMO_ENTITIES)
      setLoading(false)
      return
    }
    try {
      const res  = await fetch(`/python-api/api/memory/${userId}`)
      const data = await res.json()
      setMemories(data.long_term  ?? [])
      setEntities(data.entities   ?? [])
    } catch { /* ignore */ }
    finally { setLoading(false) }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <Brain className="w-5 h-5 text-violet-400" />
            System pamięci AI
          </h2>
          <p className="text-sm text-zinc-500 mt-1">
            Agent zapamiętuje ważne fakty między sesjami i śledzi encje projektu
          </p>
        </div>
        <button onClick={fetchMemory} className="flex items-center gap-2 text-xs text-zinc-400 hover:text-white border border-zinc-700 rounded-lg px-3 py-1.5 transition-colors">
          <RefreshCw className="w-3 h-3" />
          Odśwież
        </button>
      </div>

      {/* Jak działa pamięć – edukacja */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <MemoryTypeCard
          icon={<Clock className="w-4 h-4 text-amber-400" />}
          title="Krótkotrwała"
          description="Ostatnie 10 wiadomości w sesji. Znika po zamknięciu okna."
          color="amber"
          tech="InMemoryChatMessageHistory"
        />
        <MemoryTypeCard
          icon={<Database className="w-4 h-4 text-violet-400" />}
          title="Długotrwała"
          description="Ważne fakty zapisane jako wektory w Supabase. Trwa między sesjami."
          color="violet"
          tech="VectorStoreRetrieverMemory + pgvector"
        />
        <MemoryTypeCard
          icon={<Tag className="w-4 h-4 text-blue-400" />}
          title="Encje"
          description="Osoby, projekty i tickety które agent śledzi automatycznie."
          color="blue"
          tech="Custom EntityMemory (Supabase)"
        />
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-zinc-800 pb-0">
        {(['long_term', 'entities'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-violet-500 text-violet-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {tab === 'long_term' ? `Długotrwała pamięć (${memories.length})` : `Encje (${entities.length})`}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-32">
          <div className="animate-spin w-6 h-6 border-2 border-violet-600 border-t-transparent rounded-full" />
        </div>
      ) : activeTab === 'long_term' ? (
        <LongTermMemoryView memories={memories} />
      ) : (
        <EntityMemoryView entities={entities} />
      )}
    </div>
  )
}

function LongTermMemoryView({ memories }: { memories: Memory[] }) {
  if (memories.length === 0) {
    return (
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="py-12 text-center">
          <Brain className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
          <p className="text-zinc-500 text-sm">Brak zapamiętanych faktów.</p>
          <p className="text-zinc-600 text-xs mt-1">Agent zapisuje ważne informacje automatycznie podczas rozmowy.</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <ScrollArea className="h-80">
      <div className="space-y-2 pr-4">
        {memories.map((mem, i) => (
          <div key={i} className="flex items-start gap-3 bg-zinc-900 border border-zinc-800 rounded-lg p-3">
            <div className="w-1 self-stretch rounded-full bg-violet-600 flex-shrink-0"
              style={{ opacity: mem.importance }} />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-zinc-200">{mem.content}</p>
            </div>
            <Badge className="bg-zinc-800 text-zinc-400 text-xs flex-shrink-0">
              {Math.round(mem.importance * 100)}%
            </Badge>
          </div>
        ))}
      </div>
    </ScrollArea>
  )
}

function EntityMemoryView({ entities }: { entities: Entity[] }) {
  if (entities.length === 0) {
    return (
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="py-12 text-center">
          <User className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
          <p className="text-zinc-500 text-sm">Brak śledzonych encji.</p>
          <p className="text-zinc-600 text-xs mt-1">Agent automatycznie wykrywa osoby, projekty i tickety z rozmów.</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <ScrollArea className="h-80">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pr-4">
        {entities.map((entity, i) => (
          <Card key={i} className="bg-zinc-900 border-zinc-800">
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="font-medium text-white text-sm">{entity.name}</span>
                <Badge className={`${ENTITY_COLORS[entity.type] ?? ENTITY_COLORS.other} text-xs`}>
                  {entity.type}
                </Badge>
              </div>
              <ul className="space-y-1">
                {entity.facts.map((fact, j) => (
                  <li key={j} className="text-xs text-zinc-400 flex items-start gap-1">
                    <span className="text-zinc-600 mt-0.5">•</span>
                    {fact}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </ScrollArea>
  )
}

function MemoryTypeCard({ icon, title, description, color, tech }: {
  icon: React.ReactNode; title: string; description: string; color: string; tech: string
}) {
  const colorMap: Record<string, string> = {
    amber:  "border-amber-500/20",
    violet: "border-violet-500/20",
    blue:   "border-blue-500/20",
  }
  return (
    <Card className={`bg-zinc-900 border ${colorMap[color]}`}>
      <CardContent className="pt-4">
        <div className="flex items-center gap-2 mb-2">
          {icon}
          <span className="text-sm font-medium text-white">{title}</span>
        </div>
        <p className="text-xs text-zinc-400 mb-2">{description}</p>
        <code className="text-xs text-zinc-600 font-mono">{tech}</code>
      </CardContent>
    </Card>
  )
}
