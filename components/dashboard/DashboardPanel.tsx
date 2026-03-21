'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { AlertTriangle, CheckCircle, GitPullRequest, Bug, Zap, TrendingUp, RefreshCw } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line } from 'recharts'
import type { ProjectMetrics } from '@/types'

const RISK_COLORS = {
  low:      'text-green-400',
  medium:   'text-amber-400',
  high:     'text-orange-400',
  critical: 'text-red-400',
}

const RISK_LABELS = {
  low:      'Niskie',
  medium:   'Średnie',
  high:     'Wysokie',
  critical: 'Krytyczne',
}

// Dane do wykresów (demo)
const velocityData = [
  { sprint: 'S1', points: 34 },
  { sprint: 'S2', points: 41 },
  { sprint: 'S3', points: 38 },
  { sprint: 'S4', points: 45 },
  { sprint: 'S5', points: 42 },
]

const codeQualityData = [
  { week: 'Tydz 1', score: 88 },
  { week: 'Tydz 2', score: 82 },
  { week: 'Tydz 3', score: 79 },
  { week: 'Tydz 4', score: 74 },
]

interface Props { isDemoMode: boolean }

export function DashboardPanel({ isDemoMode }: Props) {
  const [metrics, setMetrics] = useState<ProjectMetrics | null>(null)
  const [loading, setLoading] = useState(true)
  const [ingesting, setIngesting] = useState(false)

  useEffect(() => { fetchMetrics() }, [isDemoMode])

  async function fetchMetrics() {
    setLoading(true)
    try {
      const res  = await fetch(`/api/metrics?demo=${isDemoMode}`)
      const data = await res.json()
      setMetrics(data)
    } catch { /* ignore */ } finally {
      setLoading(false)
    }
  }

  async function triggerIngest() {
    setIngesting(true)
    try {
      await fetch('/api/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sources: ['github', 'notion', 'jira', 'linear'] }) })
      await fetchMetrics()
    } finally {
      setIngesting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin w-8 h-8 border-2 border-violet-600 border-t-transparent rounded-full" />
      </div>
    )
  }

  const m = metrics!

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">Project Health</h2>
          <p className="text-sm text-zinc-500">Ostatnia synchronizacja: {new Date(m?.lastUpdated ?? Date.now()).toLocaleString('pl-PL')}</p>
        </div>
        <button
          onClick={triggerIngest}
          disabled={ingesting || isDemoMode}
          className="flex items-center gap-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-sm text-zinc-300 px-4 py-2 rounded-lg transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${ingesting ? 'animate-spin' : ''}`} />
          {ingesting ? 'Synchronizuję...' : 'Synchronizuj dane'}
        </button>
      </div>

      {/* Metrics cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard
          title="Open Issues"
          value={m?.openIssues ?? 0}
          icon={<AlertTriangle className="w-4 h-4 text-amber-400" />}
          color="amber"
        />
        <MetricCard
          title="Open PRs"
          value={m?.openPRs ?? 0}
          icon={<GitPullRequest className="w-4 h-4 text-blue-400" />}
          color="blue"
        />
        <MetricCard
          title="Code Quality"
          value={`${m?.codeQualityScore ?? 0}/100`}
          icon={<Zap className="w-4 h-4 text-violet-400" />}
          color="violet"
          subtitle={m?.codeQualityScore >= 80 ? 'Dobry' : m?.codeQualityScore >= 60 ? 'Wymaga uwagi' : 'Krytyczny'}
        />
        <MetricCard
          title="Krytyczne błędy"
          value={m?.criticalCodeIssues ?? 0}
          icon={<Bug className="w-4 h-4 text-red-400" />}
          color="red"
        />
      </div>

      {/* Risk level banner */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-zinc-500 mb-1">Poziom ryzyka projektu</p>
              <p className={`text-2xl font-bold ${RISK_COLORS[m?.riskLevel ?? 'low']}`}>
                {RISK_LABELS[m?.riskLevel ?? 'low']}
              </p>
            </div>
            <div className="flex gap-2">
              {m?.blockers > 0 && (
                <Badge className="bg-red-500/20 text-red-400 border-red-500/30">
                  {m.blockers} {m.blockers === 1 ? 'bloker' : 'blokery'}
                </Badge>
              )}
              <Badge className="bg-zinc-800 text-zinc-400">
                {m?.openIssues} issues
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="bg-zinc-900 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-sm text-zinc-400 flex items-center gap-2">
              <TrendingUp className="w-4 h-4" />
              Sprint Velocity
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={velocityData}>
                <XAxis dataKey="sprint" stroke="#52525b" tick={{ fill: '#71717a', fontSize: 12 }} />
                <YAxis stroke="#52525b" tick={{ fill: '#71717a', fontSize: 12 }} />
                <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '8px', color: '#f4f4f5' }} />
                <Bar dataKey="points" fill="#7c3aed" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="bg-zinc-900 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-sm text-zinc-400 flex items-center gap-2">
              <CheckCircle className="w-4 h-4" />
              Code Quality trend
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={codeQualityData}>
                <XAxis dataKey="week" stroke="#52525b" tick={{ fill: '#71717a', fontSize: 12 }} />
                <YAxis stroke="#52525b" tick={{ fill: '#71717a', fontSize: 12 }} domain={[60, 100]} />
                <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '8px', color: '#f4f4f5' }} />
                <Line type="monotone" dataKey="score" stroke="#7c3aed" strokeWidth={2} dot={{ fill: '#7c3aed', r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

// ------ Karta metryki ------

function MetricCard({ title, value, icon, color, subtitle }: {
  title: string; value: string | number; icon: React.ReactNode; color: string; subtitle?: string
}) {
  const colorMap: Record<string, string> = {
    amber:  'bg-amber-500/10 border-amber-500/20',
    blue:   'bg-blue-500/10 border-blue-500/20',
    violet: 'bg-violet-500/10 border-violet-500/20',
    red:    'bg-red-500/10 border-red-500/20',
  }

  return (
    <Card className={`${colorMap[color] ?? 'bg-zinc-900 border-zinc-800'} border`}>
      <CardContent className="pt-4">
        <div className="flex items-start justify-between mb-2">
          <p className="text-xs text-zinc-500">{title}</p>
          {icon}
        </div>
        <p className="text-2xl font-bold text-white">{value}</p>
        {subtitle && <p className="text-xs text-zinc-500 mt-1">{subtitle}</p>}
      </CardContent>
    </Card>
  )
}
