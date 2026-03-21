// ============================================================
// LANGGRAPH ORCHESTRATOR – Mózg systemu Meridian
//
// Graf agentów który decyduje:
// - który agent odpowiada na pytanie
// - czy kod wymaga review
// - czy wysłać alert na Slack
// - jak połączyć wyniki wszystkich agentów
// ============================================================

import { StateGraph, Annotation, START, END } from '@langchain/langgraph'
import { ChatAnthropic } from '@langchain/anthropic'
import { retrieve, retrieveDemo, formatContext } from '@/lib/rag/retriever'
import { sendSlackAlert } from '@/lib/ingestion/slack'
import type { AgentState, Document, CodeIssue } from '@/types'

// ------ MODEL AI ------
// Claude Sonnet 4.6 – najlepszy balans cena/jakość dla produkcji
const claude = new ChatAnthropic({
  model:       'claude-sonnet-4-6',
  apiKey:      process.env.ANTHROPIC_API_KEY,
  temperature: 0,
})

// ------ DEFINICJA STANU GRAFU ------
// Annotation to sposób LangGraph na definiowanie co jest w "pamięci" agenta
// reducer: łączy poprzedni stan z nowym (wiadomości są doklejane, reszta nadpisywana)

const AgentStateAnnotation = Annotation.Root({
  messages:    Annotation<AgentState['messages']>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  query:       Annotation<string>({ reducer: (_, b) => b, default: () => '' }),
  context:     Annotation<Document[]>({ reducer: (_, b) => b, default: () => [] }),
  analysis:    Annotation<string | undefined>({ reducer: (_, b) => b, default: () => undefined }),
  codeReview:  Annotation<CodeIssue[] | undefined>({ reducer: (_, b) => b, default: () => undefined }),
  report:      Annotation<string | undefined>({ reducer: (_, b) => b, default: () => undefined }),
  shouldAlert: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  projectId:   Annotation<string | undefined>({ reducer: (_, b) => b, default: () => undefined }),
  isDemoMode:  Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
})

type State = typeof AgentStateAnnotation.State

// ============================================================
// WĘZEŁ 1: ROUTER
// Analizuje pytanie i resetuje stan alertu
// ============================================================

async function routerNode(_state: State) {
  return { shouldAlert: false }
}

// ============================================================
// WĘZEŁ 2: RESEARCHER (RAG)
// Szuka w bazie danych dokumentów pasujących do pytania
// ============================================================

async function researcherNode(state: State) {
  console.log('🔍 Researcher: szukam w bazie wiedzy...')

  // W trybie demo używamy fake danych (bez Supabase)
  const docs = state.isDemoMode
    ? await retrieveDemo(state.query)
    : await retrieve(state.query, {
        matchCount:     8,
        matchThreshold: 0.5,
        filterProject:  state.projectId,
      })

  console.log(`✅ Researcher: znaleziono ${docs.length} dokumentów`)
  return { context: docs }
}

// ============================================================
// WĘZEŁ 3: ANALYST
// Analizuje dane, identyfikuje ryzyka i blokery
// ============================================================

async function analystNode(state: State) {
  console.log('🔬 Analyst: analizuję dane projektu...')

  const context = formatContext(state.context)

  const prompt = `Jesteś analitykiem projektu IT. Przeanalizuj poniższe dane i odpowiedz na pytanie użytkownika.

PYTANIE: ${state.query}

DANE Z PROJEKTU:
${context}

Odpowiedz konkretnie i po ludzku (bez żargonu technicznego). Jeśli widzisz ryzyka lub blokery – wymień je.
Jeśli brakuje danych – powiedz wprost że nie masz wystarczających informacji.`

  const response = await claude.invoke(prompt)
  const analysis = typeof response.content === 'string' ? response.content : JSON.stringify(response.content)

  // Sprawdź czy analiza wykryła coś krytycznego
  const hasCritical = analysis.toLowerCase().includes('krytyczny') ||
                      analysis.toLowerCase().includes('blokuje') ||
                      analysis.toLowerCase().includes('zagrożony')

  return { analysis, shouldAlert: hasCritical }
}

// ============================================================
// WĘZEŁ 4: CODE REVIEW AGENT
// Analizuje kod i wyjaśnia problemy w ludzkim języku
// ============================================================

async function codeReviewNode(state: State) {
  console.log('👨‍💻 Code Review Agent: analizuję kod...')

  const codeContext = state.context
    .filter(d => d.source === 'github' && d.metadata?.type === 'pull_request')
    .map(d => d.content)
    .join('\n\n')

  if (!codeContext) return { codeReview: [] as CodeIssue[] }

  const prompt = `Jesteś senior developerem robiącym code review.
Przeanalizuj poniższe zmiany kodu i znajdź potencjalne problemy.

KOD DO PRZEGLĄDU:
${codeContext}

Dla każdego problemu odpowiedz w formacie JSON:
{
  "issues": [
    {
      "filePath": "nazwa pliku",
      "severity": "critical|warning|info",
      "problem": "opis problemu po ludzku (bez żargonu)",
      "fix": "poprawiony fragment kodu",
      "explanation": "dlaczego to jest problem i jak działa fix"
    }
  ]
}

Jeśli nie ma problemów, zwróć: {"issues": []}`

  const response = await claude.invoke(prompt)
  const content  = typeof response.content === 'string' ? response.content : ''

  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    const parsed    = jsonMatch ? JSON.parse(jsonMatch[0]) : { issues: [] }
    return { codeReview: parsed.issues as CodeIssue[] }
  } catch {
    return { codeReview: [] as CodeIssue[] }
  }
}

// ============================================================
// WĘZEŁ 5: REPORTER
// Generuje czytelny raport końcowy
// ============================================================

async function reporterNode(state: State) {
  console.log('📝 Reporter: generuję odpowiedź...')

  const context  = formatContext(state.context)
  const analysis = state.analysis ?? ''

  const prompt = `Jesteś asystentem PM. Na podstawie analizy daj użytkownikowi konkretną, pomocną odpowiedź.

PYTANIE UŻYTKOWNIKA: ${state.query}

ANALIZA: ${analysis}

DANE ŹRÓDŁOWE:
${context}

Odpowiedź powinna być:
- Krótka i konkretna (max 3-4 akapity)
- Zrozumiała dla osób nietech
- Zakończona konkretnymi next steps (jeśli są potrzebne)
- Jeśli cytuje dane z systemu, podaj źródło (np. "wg GitHub Issue #47")`

  const response = await claude.invoke(prompt)
  const content  = typeof response.content === 'string' ? response.content : ''

  return {
    report: content,
    messages: [{
      id:        crypto.randomUUID(),
      role:      'assistant' as const,
      content,
      sources:   state.context,
      createdAt: new Date().toISOString(),
    }],
  }
}

// ============================================================
// WĘZEŁ 6: ALERTER
// Wysyła alerty na Slack gdy wykryto krytyczne problemy
// ============================================================

async function alerterNode(state: State) {
  if (!state.shouldAlert || state.isDemoMode) return {}

  console.log('🚨 Alerter: wysyłam alert na Slack...')

  const message = state.codeReview && state.codeReview.length > 0
    ? `Wykryto ${state.codeReview.filter(i => i.severity === 'critical').length} krytycznych problemów w kodzie.\n${state.analysis ?? ''}`
    : state.analysis ?? 'Wykryto ryzyko w projekcie'

  await sendSlackAlert(message, 'warning')
  return {}
}

// ============================================================
// CONDITIONAL EDGE – decyduje czy uruchomić code review
// ============================================================

function shouldRunCodeReview(state: State): string {
  const query          = state.query.toLowerCase()
  const hasCodeContext = state.context.some(
    d => d.source === 'github' && d.metadata?.type === 'pull_request'
  )

  if (hasCodeContext || query.includes('kod') || query.includes('pr') || query.includes('pull request')) {
    return 'code_review'
  }
  return 'reporter'
}

// ============================================================
// BUDOWANIE GRAFU – łańcuchowanie addNode żeby TypeScript
// mógł śledzić nazwy węzłów (wymagane w LangGraph 1.x)
// ============================================================

export function buildMeridianGraph() {
  return new StateGraph(AgentStateAnnotation)
    .addNode('router',      routerNode)
    .addNode('researcher',  researcherNode)
    .addNode('analyst',     analystNode)
    .addNode('code_review', codeReviewNode)
    .addNode('reporter',    reporterNode)
    .addNode('alerter',     alerterNode)
    .addEdge(START,          'router')
    .addEdge('router',       'researcher')
    .addEdge('researcher',   'analyst')
    .addConditionalEdges('analyst', shouldRunCodeReview)
    .addEdge('code_review',  'reporter')
    .addEdge('reporter',     'alerter')
    .addEdge('alerter',      END)
    .compile()
}

// Singleton – kompilujemy graf raz przy starcie serwera
let _graph: ReturnType<typeof buildMeridianGraph> | null = null

export function getMeridianGraph() {
  if (!_graph) _graph = buildMeridianGraph()
  return _graph
}
