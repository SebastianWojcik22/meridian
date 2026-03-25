'use client'

import { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { DashboardPanel } from '@/components/dashboard/DashboardPanel'
import { CodeReviewPanel } from '@/components/code-review/CodeReviewPanel'
import { ReportsPanel } from '@/components/reports/ReportsPanel'
import { MemoryPanel } from '@/components/memory/MemoryPanel'
import { BrainCircuit, LayoutDashboard, Code2, FileText, Zap, Brain } from 'lucide-react'

export default function Home() {
  const [isDemoMode, setIsDemoMode] = useState(true)

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col">

      {/* ---- HEADER ---- */}
      <header className="border-b border-zinc-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-600 flex items-center justify-center">
            <BrainCircuit className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-white">Meridian</h1>
            <p className="text-xs text-zinc-500">AI Project Intelligence</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Demo mode toggle */}
          <button
            onClick={() => setIsDemoMode(!isDemoMode)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              isDemoMode
                ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                : 'bg-green-500/20 text-green-400 border border-green-500/30'
            }`}
          >
            <Zap className="w-3 h-3" />
            {isDemoMode ? 'Demo Mode' : 'Live Mode'}
          </button>

          <Badge variant="secondary" className="bg-violet-500/20 text-violet-300 border-violet-500/30">
            Beta
          </Badge>
        </div>
      </header>

      {/* ---- DEMO BANNER ---- */}
      {isDemoMode && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-2 text-center">
          <p className="text-xs text-amber-400">
            Demo Mode – widzisz przykładowe dane projektu &quot;TechCorp Q1&quot;.{' '}
            <button
              onClick={() => setIsDemoMode(false)}
              className="underline hover:no-underline"
            >
              Przełącz na Live Mode
            </button>{' '}
            żeby połączyć własne API.
          </p>
        </div>
      )}

      {/* ---- MAIN TABS ---- */}
      <main className="flex-1 p-6">
        <Tabs defaultValue="chat" className="h-full">
          <TabsList className="bg-zinc-900 border border-zinc-800 mb-6">
            <TabsTrigger value="chat" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white">
              <BrainCircuit className="w-4 h-4 mr-2" />
              Chat
            </TabsTrigger>
            <TabsTrigger value="dashboard" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white">
              <LayoutDashboard className="w-4 h-4 mr-2" />
              Dashboard
            </TabsTrigger>
            <TabsTrigger value="code-review" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white">
              <Code2 className="w-4 h-4 mr-2" />
              Code Review
            </TabsTrigger>
            <TabsTrigger value="reports" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white">
              <FileText className="w-4 h-4 mr-2" />
              Raporty
            </TabsTrigger>
            <TabsTrigger value="memory" className="data-[state=active]:bg-violet-600 data-[state=active]:text-white">
              <Brain className="w-4 h-4 mr-2" />
              Pamięć AI
            </TabsTrigger>
          </TabsList>

          <TabsContent value="chat">
            <ChatPanel isDemoMode={isDemoMode} />
          </TabsContent>

          <TabsContent value="dashboard">
            <DashboardPanel isDemoMode={isDemoMode} />
          </TabsContent>

          <TabsContent value="code-review">
            <CodeReviewPanel isDemoMode={isDemoMode} />
          </TabsContent>

          <TabsContent value="reports">
            <ReportsPanel isDemoMode={isDemoMode} />
          </TabsContent>

          <TabsContent value="memory">
            <MemoryPanel isDemoMode={isDemoMode} />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
