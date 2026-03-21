// ============================================================
// GITHUB WEBHOOK – /api/webhook
// GitHub wywołuje ten endpoint automatycznie gdy ktoś otworzy PR
// Uruchamia Code Review Agenta bez klikania czegokolwiek
//
// Jak skonfigurować: GitHub repo → Settings → Webhooks → Add webhook
// Payload URL: https://twoja-domena.vercel.app/api/webhook
// Events: Pull requests
// ============================================================

import { NextRequest } from 'next/server'
import { createHmac }  from 'crypto'
import { fetchGitHubPRs, githubPRsToDocuments } from '@/lib/ingestion/github'
import { embedAndStore } from '@/lib/rag/embedder'
import { getMeridianGraph } from '@/lib/agents/graph'
import { supabaseAdmin } from '@/lib/supabase/client'

export const runtime = 'nodejs'

// Weryfikacja podpisu od GitHub – bezpieczeństwo
// GitHub podpisuje każdy webhook tajnym kluczem (GITHUB_WEBHOOK_SECRET)
// Bez tej weryfikacji ktokolwiek mógłby wysłać fałszywy webhook
function verifyGitHubSignature(payload: string, signature: string): boolean {
  const secret = process.env.GITHUB_WEBHOOK_SECRET
  if (!secret) return true  // w dev możemy pominąć

  const expected = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`
  return expected === signature
}

export async function POST(req: NextRequest) {
  const payload   = await req.text()
  const signature = req.headers.get('x-hub-signature-256') ?? ''
  const event     = req.headers.get('x-github-event') ?? ''

  // Sprawdzamy czy webhook jest autentyczny
  if (!verifyGitHubSignature(payload, signature)) {
    return Response.json({ error: 'Invalid signature' }, { status: 401 })
  }

  // Obsługujemy tylko pull_request events
  if (event !== 'pull_request') {
    return Response.json({ message: 'Event ignored' })
  }

  const body   = JSON.parse(payload)
  const action = body.action  // 'opened' | 'synchronize' | 'closed'

  // Uruchamiamy code review tylko gdy PR jest otwarty lub zaktualizowany
  if (action !== 'opened' && action !== 'synchronize') {
    return Response.json({ message: 'Action ignored' })
  }

  const prNumber = body.pull_request.number
  const prTitle  = body.pull_request.title
  const prUrl    = body.pull_request.html_url

  console.log(`🔔 Webhook: nowy PR #${prNumber} "${prTitle}" – uruchamiam Code Review Agent`)

  // Pobieramy PR z diffem (includeDiff: true)
  const prs  = await fetchGitHubPRs(true)
  const pr   = prs.find(p => p.number === prNumber)
  if (!pr) return Response.json({ error: 'PR not found' }, { status: 404 })

  // Zapisujemy do bazy (żeby było w RAG)
  const docs = githubPRsToDocuments([pr])
  await embedAndStore(docs)

  // Uruchamiamy graf agenta z pytaniem o code review
  const graph  = getMeridianGraph()
  const result = await graph.invoke({
    messages:    [],
    query:       `Zrób code review Pull Requesta #${prNumber}: ${prTitle}`,
    context:     docs,
    shouldAlert: false,
    isDemoMode:  false,
    projectId:   undefined,
  })

  // Zapisujemy wyniki code review do Supabase
  if (result.codeReview && result.codeReview.length > 0) {
    await supabaseAdmin.from('code_reviews').insert(
      result.codeReview.map((issue: any) => ({
        pr_number:   prNumber,
        pr_title:    prTitle,
        pr_url:      prUrl,
        file_path:   issue.filePath,
        severity:    issue.severity,
        problem:     issue.problem,
        fix:         issue.fix,
        explanation: issue.explanation,
        status:      'open',
      }))
    )
  }

  return Response.json({ success: true, issuesFound: result.codeReview?.length ?? 0 })
}
