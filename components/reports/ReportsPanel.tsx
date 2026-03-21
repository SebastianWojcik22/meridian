'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FileText, Loader2, Download, TrendingUp, Shield, Code2, Calendar } from 'lucide-react'
import type { ReportType } from '@/types'

const REPORT_TYPES: { type: ReportType; label: string; icon: React.ReactNode; description: string }[] = [
  { type: 'weekly',       label: 'Weekly Report',     icon: <Calendar className="w-4 h-4" />,    description: 'Podsumowanie tygodnia – co zrobiono, co jest w toku, ryzyka i plan' },
  { type: 'sprint',       label: 'Sprint Report',     icon: <TrendingUp className="w-4 h-4" />,  description: 'Status sprintu, velocity, burndown i co nie zdążono' },
  { type: 'risk',         label: 'Risk Register',     icon: <Shield className="w-4 h-4" />,      description: 'Lista ryzyk z poziomem, opisem i rekomendacjami' },
  { type: 'code_quality', label: 'Code Quality',      icon: <Code2 className="w-4 h-4" />,       description: 'Wynik jakości kodu, najczęstsze problemy i rekomendacje dla zespołu' },
]

const DEMO_REPORT = `## Weekly Report – 17-21 marca 2026

### Podsumowanie
Sprint 3 przebiega zgodnie z planem z drobnymi odchyleniami. Zespół ukończył 34/42 punkty story. Moduł płatności czeka na poprawki code review przed wdrożeniem.

### Co zostało zrobione
- ✅ Integracja z API Stripe (PR #45) – ukończona po poprawkach
- ✅ Refaktoryzacja modułu użytkowników – poprawia czytelność kodu
- ✅ Migracja bazy danych dla tabeli orders – wdrożona na staging
- ✅ Testy jednostkowe dla payment service – 94% coverage

### Co jest w toku
- 🔄 PR #47 (integracja płatności) – wymaga poprawek: 2 krytyczne błędy w code review
- 🔄 Dashboard dla klienta – 60% ukończony, deadline czwartek
- 🔄 Dokumentacja API – Jan K. pracuje, gotowa w piątek

### Blokery i ryzyka
- ⚠️ PR #47 zawiera krytyczny błąd bezpieczeństwa (klucz API w kodzie) – BLOKUJE wdrożenie
- ⚠️ 2 developerów nieobecnych w środę – może opóźnić daily review
- ℹ️ Środowisko staging niestabilne – wpływa na testy QA

### Code Quality
Wynik jakości kodu w tym tygodniu: **74/100** (spadek z 82 poprzednio)
Główne problemy: brak obsługi błędów w webhook handlers, 1 klucz API w kodzie

### Plan na następny tydzień
1. Naprawić błędy z PR #47 i wdrożyć na produkcję
2. Ukończyć dashboard dla klienta
3. Code review sesja zespołowa w poniedziałek 10:00`

interface Props { isDemoMode: boolean }

export function ReportsPanel({ isDemoMode }: Props) {
  const [generating, setGenerating] = useState<ReportType | null>(null)
  const [report, setReport]         = useState<string | null>(null)
  const [reportType, setReportType] = useState<ReportType | null>(null)

  async function generateReport(type: ReportType) {
    setGenerating(type)
    setReport(null)

    if (isDemoMode) {
      // W trybie demo pokazujemy przykładowy raport po krótkim opóźnieniu
      await new Promise(r => setTimeout(r, 1500))
      setReport(DEMO_REPORT)
      setReportType(type)
      setGenerating(null)
      return
    }

    try {
      const res  = await fetch('/api/reports', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ type, isDemoMode }),
      })
      const data = await res.json()
      setReport(data.report)
      setReportType(type)
    } finally {
      setGenerating(null)
    }
  }

  function downloadReport() {
    if (!report) return
    const blob = new Blob([report], { type: 'text/markdown' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `meridian-${reportType}-${new Date().toISOString().split('T')[0]}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Raporty AI</h2>
        <p className="text-sm text-zinc-500">Generowane automatycznie z danych projektu – bez kopiowania i wklejania</p>
      </div>

      {/* Przyciski typów raportów */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {REPORT_TYPES.map(({ type, label, icon, description }) => (
          <button
            key={type}
            onClick={() => generateReport(type)}
            disabled={!!generating}
            className="bg-zinc-900 border border-zinc-800 hover:border-violet-500 rounded-lg p-4 text-left transition-colors group disabled:opacity-50"
          >
            <div className="flex items-center gap-2 mb-2 text-zinc-400 group-hover:text-violet-400 transition-colors">
              {generating === type ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
              <span className="text-sm font-medium text-white">{label}</span>
            </div>
            <p className="text-xs text-zinc-500">{description}</p>
          </button>
        ))}
      </div>

      {/* Wygenerowany raport */}
      {generating && !report && (
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="py-12 flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-violet-500" />
            <p className="text-sm text-zinc-400">Analizuję dane projektu i generuję raport...</p>
            <p className="text-xs text-zinc-600">Przeszukuję GitHub, Jira, Notion i Linear</p>
          </CardContent>
        </Card>
      )}

      {report && (
        <Card className="bg-zinc-900 border-zinc-800">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm text-zinc-400 flex items-center gap-2">
                <FileText className="w-4 h-4" />
                {REPORT_TYPES.find(r => r.type === reportType)?.label}
                <Badge className="bg-violet-500/20 text-violet-400 border-violet-500/30 ml-2">Gotowy</Badge>
              </CardTitle>
              <button
                onClick={downloadReport}
                className="flex items-center gap-2 text-xs text-zinc-400 hover:text-white transition-colors border border-zinc-700 rounded-md px-3 py-1.5"
              >
                <Download className="w-3 h-3" />
                Pobierz .md
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Renderujemy markdown jako pre-formatted text */}
            <pre className="whitespace-pre-wrap text-sm text-zinc-300 leading-relaxed font-sans">
              {report}
            </pre>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
