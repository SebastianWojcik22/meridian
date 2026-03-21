// ============================================================
// LINEAR CONNECTOR
// Pobiera: issues i sprinty z Linear przez GraphQL API
// Linear używa GraphQL (nie REST) – wysyłamy zapytania jako tekst
// ============================================================

import type { Document, LinearIssue } from '@/types'

const LINEAR_API = 'https://api.linear.app/graphql'

async function linearQuery(query: string, variables = {}) {
  const res = await fetch(LINEAR_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization:  process.env.LINEAR_API_KEY || '',
    },
    body: JSON.stringify({ query, variables }),
  })
  const json = await res.json()
  if (json.errors) throw new Error(JSON.stringify(json.errors))
  return json.data
}

// ------ POBIERANIE ISSUES ------

export async function fetchLinearIssues(): Promise<LinearIssue[]> {
  // GraphQL query – pobieramy ostatnie 100 issues z ich stanem i priorytetem
  const data = await linearQuery(`
    query {
      issues(first: 100, orderBy: updatedAt) {
        nodes {
          id
          identifier
          title
          description
          state { name }
          priority
          assignee { name }
          url
        }
      }
    }
  `)

  return data.issues.nodes.map((issue: any) => ({
    id:          issue.id,
    identifier:  issue.identifier,   // np. "ENG-42"
    title:       issue.title,
    description: issue.description ?? null,
    state:       issue.state?.name ?? 'Unknown',
    priority:    issue.priority ?? 0,
    assignee:    issue.assignee?.name ?? null,
    url:         issue.url,
  }))
}

// Mapowanie numeryczne priorytetu Linear na czytelny tekst
const PRIORITY_LABELS: Record<number, string> = {
  0: 'Brak',
  1: 'Pilny',
  2: 'Wysoki',
  3: 'Średni',
  4: 'Niski',
}

// ------ KONWERSJA DO DOKUMENTÓW ------

export function linearIssuesToDocuments(issues: LinearIssue[]): Document[] {
  return issues.map(issue => ({
    id: crypto.randomUUID(),
    content: [
      `Linear ${issue.identifier}: ${issue.title}`,
      issue.description ?? '(brak opisu)',
      `Status: ${issue.state}`,
      `Priorytet: ${PRIORITY_LABELS[issue.priority] ?? issue.priority}`,
      `Przypisany: ${issue.assignee ?? 'nikt'}`,
    ].join('\n'),
    metadata: {
      type:       'linear_issue',
      identifier: issue.identifier,
      state:      issue.state,
      priority:   issue.priority,
      url:        issue.url,
    },
    source:   'linear',
    sourceId: issue.id,
  }))
}
