// ============================================================
// INGEST API ROUTE – /api/ingest
// Pobiera dane ze wszystkich źródeł i zapisuje do Supabase
// Wywoływana ręcznie (przycisk w UI) lub przez cron job
// ============================================================

import { NextRequest } from 'next/server'
import { fetchGitHubIssues, fetchGitHubPRs, githubIssuesToDocuments, githubPRsToDocuments } from '@/lib/ingestion/github'
import { fetchNotionPages, notionPagesToDocuments } from '@/lib/ingestion/notion'
import { fetchJiraIssues, jiraIssuesToDocuments } from '@/lib/ingestion/jira'
import { fetchLinearIssues, linearIssuesToDocuments } from '@/lib/ingestion/linear'
import { embedAndStore } from '@/lib/rag/embedder'

export const runtime = 'nodejs'
export const maxDuration = 120   // ingestion może trwać długo

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { sources = ['github', 'notion', 'jira', 'linear'] } = body

  const results: Record<string, number | string> = {}

  // Pobieramy dane równolegle z wszystkich źródeł (Promise.allSettled)
  // allSettled = nie zatrzymuj się gdy jedno źródło zawiedzie
  const tasks = await Promise.allSettled([

    // GITHUB
    sources.includes('github') && (async () => {
      const issues  = await fetchGitHubIssues()
      const prs     = await fetchGitHubPRs()
      const docs    = [...githubIssuesToDocuments(issues), ...githubPRsToDocuments(prs)]
      await embedAndStore(docs)
      results.github = docs.length
    })(),

    // NOTION
    sources.includes('notion') && (async () => {
      const pages = await fetchNotionPages()
      const docs  = notionPagesToDocuments(pages)
      await embedAndStore(docs)
      results.notion = docs.length
    })(),

    // JIRA
    sources.includes('jira') && (async () => {
      const issues = await fetchJiraIssues()
      const docs   = jiraIssuesToDocuments(issues)
      await embedAndStore(docs)
      results.jira = docs.length
    })(),

    // LINEAR
    sources.includes('linear') && (async () => {
      const issues = await fetchLinearIssues()
      const docs   = linearIssuesToDocuments(issues)
      await embedAndStore(docs)
      results.linear = docs.length
    })(),
  ])

  // Zbieramy błędy (jeśli jakieś źródło nie zadziałało)
  const errors = tasks
    .filter(t => t.status === 'rejected')
    .map(t => (t as PromiseRejectedResult).reason?.message)

  return Response.json({
    success: true,
    ingested: results,
    errors: errors.length > 0 ? errors : undefined,
  })
}
