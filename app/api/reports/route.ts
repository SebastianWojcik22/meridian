// ============================================================
// REPORTS API ROUTE – /api/reports
// GET:  zwraca historię raportów
// POST: generuje nowy raport (weekly, sprint, code_quality)
// ============================================================

import { NextRequest } from 'next/server'
import { ChatAnthropic } from '@langchain/anthropic'
import { retrieve, retrieveDemo, formatContext } from '@/lib/rag/retriever'
import { supabaseAdmin } from '@/lib/supabase/client'
import type { ReportType } from '@/types'

export const runtime = 'nodejs'
export const maxDuration = 60

const claude = new ChatAnthropic({
  model:       'claude-sonnet-4-6',
  apiKey:      process.env.ANTHROPIC_API_KEY,
  temperature: 0.3,
})

// ------ GET: Pobierz historię raportów ------

export async function GET() {
  const { data, error } = await supabaseAdmin
    .from('reports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20)

  if (error) return Response.json({ error: error.message }, { status: 500 })
  return Response.json(data ?? [])
}

// ------ POST: Wygeneruj nowy raport ------

export async function POST(req: NextRequest) {
  const { type = 'weekly', projectId, isDemoMode = false }: {
    type: ReportType; projectId?: string; isDemoMode: boolean
  } = await req.json()

  // Pobieramy dane z RAG
  const query = type === 'weekly'       ? 'status projektu, sprint, zadania, blokery'
              : type === 'sprint'        ? 'sprint zadania velocity burndown'
              : type === 'code_quality'  ? 'pull request kod błędy jakość'
              :                           'ryzyka problemy zagrożenia'

  const docs = isDemoMode
    ? await retrieveDemo(query)
    : await retrieve(query, { matchCount: 12, filterProject: projectId })

  const context = formatContext(docs)

  const prompts: Record<ReportType, string> = {
    weekly: `Wygeneruj tygodniowy raport PM dla projektu.

DANE Z PROJEKTU:
${context}

Raport powinien zawierać:
1. Podsumowanie tygodnia (2-3 zdania)
2. Co zostało zrobione (lista)
3. Co jest w toku (lista)
4. Blokery i ryzyka
5. Code Quality summary (jeśli są dane)
6. Plan na następny tydzień

Pisz po polsku, jasno i bez żargonu technicznego.`,

    sprint: `Wygeneruj raport sprintu.

DANE:
${context}

Zawrzyj: cel sprintu, progress, velocity, co nie zdążono i dlaczego.`,

    risk: `Zidentyfikuj i opisz ryzyka w projekcie.

DANE:
${context}

Format: lista ryzyk z poziomem (high/medium/low), opisem i rekomendacją.`,

    code_quality: `Wygeneruj raport jakości kodu z ostatnich PR-ów.

DANE:
${context}

Zawrzyj: wynik jakości (0-100), najczęstsze problemy, rekomendacje dla zespołu.`,
  }

  const response = await claude.invoke(prompts[type])
  const content  = response.content as string

  // Zapisz raport do bazy
  const { data: saved } = await supabaseAdmin
    .from('reports')
    .insert({
      type,
      title:      `${type.charAt(0).toUpperCase() + type.slice(1)} Report – ${new Date().toLocaleDateString('pl-PL')}`,
      content:    { summary: content, highlights: [], risks: [], recommendations: [] },
      project_id: projectId,
    })
    .select()
    .single()

  return Response.json({ report: content, saved })
}
