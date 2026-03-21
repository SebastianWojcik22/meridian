// ============================================================
// METRICS API ROUTE – /api/metrics
// Zwraca dane dla dashboardu: liczniki, wskaźniki, health projektu
// ============================================================

import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/client'
import type { ProjectMetrics } from '@/types'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const isDemoMode = searchParams.get('demo') === 'true' || !process.env.OPENAI_API_KEY

  // W trybie demo zwracamy przykładowe dane
  if (isDemoMode) {
    const demoMetrics: ProjectMetrics = {
      sprintVelocity:     42,
      openIssues:         23,
      openPRs:            7,
      blockers:           2,
      codeQualityScore:   74,
      criticalCodeIssues: 3,
      riskLevel:          'medium',
      lastUpdated:        new Date().toISOString(),
    }
    return Response.json(demoMetrics)
  }

  // Pobieramy dane z Supabase
  const [issuesResult, codeReviewResult] = await Promise.all([
    // Liczba dokumentów z GitHub (issues + PR)
    supabaseAdmin
      .from('documents')
      .select('id, metadata', { count: 'exact' })
      .eq('source', 'github'),

    // Wyniki code review (ostatnie 30 dni)
    supabaseAdmin
      .from('code_reviews')
      .select('severity, status')
      .eq('status', 'open')
      .gte('created_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
  ])

  const githubDocs = issuesResult.data ?? []
  const openIssues = githubDocs.filter(d => d.metadata?.type === 'issue' && d.metadata?.state === 'open').length
  const openPRs    = githubDocs.filter(d => d.metadata?.type === 'pull_request' && d.metadata?.state === 'open').length

  const codeReviews    = codeReviewResult.data ?? []
  const criticalIssues = codeReviews.filter(r => r.severity === 'critical').length
  const totalIssues    = codeReviews.length
  const codeScore      = totalIssues === 0 ? 100 : Math.max(0, 100 - criticalIssues * 20 - (totalIssues - criticalIssues) * 5)

  const riskLevel = criticalIssues >= 3 ? 'critical'
    : criticalIssues >= 1 ? 'high'
    : openIssues > 15 ? 'medium'
    : 'low'

  const metrics: ProjectMetrics = {
    sprintVelocity:     0,   // wymaga danych z Linear/Jira – opcjonalne rozszerzenie
    openIssues,
    openPRs,
    blockers:           codeReviews.filter(r => r.severity === 'critical').length,
    codeQualityScore:   codeScore,
    criticalCodeIssues: criticalIssues,
    riskLevel,
    lastUpdated:        new Date().toISOString(),
  }

  return Response.json(metrics)
}
