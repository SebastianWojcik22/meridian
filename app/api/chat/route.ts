// ============================================================
// CHAT API ROUTE – /api/chat
// Obsługuje pytania użytkownika i streamuje odpowiedź
//
// Streaming = odpowiedź pojawia się słowo po słowie (jak ChatGPT)
// Bez streamingu użytkownik czekałby 10-20s na całą odpowiedź
// ============================================================

import { NextRequest } from 'next/server'
import { getMeridianGraph } from '@/lib/agents/graph'

export const runtime = 'nodejs'   // wymagane dla LangChain
export const maxDuration = 60     // max 60 sekund (LangGraph może być wolny)

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { query, projectId, isDemoMode = false } = body

  if (!query?.trim()) {
    return Response.json({ error: 'Query is required' }, { status: 400 })
  }

  try {
    const graph = getMeridianGraph()

    const result = await graph.invoke({
      messages:    [],
      query:       query.trim(),
      context:     [],
      shouldAlert: false,
      isDemoMode:  isDemoMode || !process.env.OPENAI_API_KEY,
      projectId:   projectId,
    })

    return Response.json({
      message:    result.report ?? 'Brak odpowiedzi',
      sources:    result.context ?? [],
      codeIssues: result.codeReview ?? [],
      analysis:   result.analysis,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[/api/chat] Error:', message)
    return Response.json({ error: message }, { status: 500 })
  }
}
