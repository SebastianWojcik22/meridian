// ============================================================
// JIRA CONNECTOR
// Pobiera: issues, sprinty, epiki z Jira Cloud
// Używa: jira-client (wrapper nad Jira REST API v3)
// ============================================================

import JiraClient from 'jira-client'
import type { Document, JiraIssue } from '@/types'

// Jira wymaga: host (np. firma.atlassian.net), email i API token
// API token generujesz na: id.atlassian.com/manage-profile/security/api-tokens
const jira = new JiraClient({
  protocol: 'https',
  host:     process.env.JIRA_HOST || '',
  username: process.env.JIRA_EMAIL || '',
  password: process.env.JIRA_API_TOKEN || '',
  apiVersion: '3',
  strictSSL:  true,
})

const PROJECT_KEY = process.env.JIRA_PROJECT_KEY || ''

// ------ POBIERANIE ISSUES Z PROJEKTU ------
// JQL (Jira Query Language) to język zapytań Jira – jak SQL ale dla tasków

export async function fetchJiraIssues(): Promise<JiraIssue[]> {
  // JQL: pobieramy wszystkie issues z projektu, posortowane od ostatnio zmienionych
  const jql = `project = "${PROJECT_KEY}" ORDER BY updated DESC`

  const result = await jira.searchJira(jql, {
    maxResults: 200,
    fields: ['summary', 'description', 'status', 'priority', 'assignee', 'sprint'],
  })

  return result.issues.map((issue: any) => ({
    id:          issue.id,
    key:         issue.key,           // np. "PROJ-123"
    summary:     issue.fields.summary,
    description: extractDescription(issue.fields.description),
    status:      issue.fields.status?.name ?? 'Unknown',
    priority:    issue.fields.priority?.name ?? 'None',
    assignee:    issue.fields.assignee?.displayName ?? null,
    sprint:      extractSprint(issue.fields.sprint),
    url:         `https://${process.env.JIRA_HOST}/browse/${issue.key}`,
  }))
}

// Jira przechowuje opis jako Atlassian Document Format (ADF) – zamieniamy na tekst
function extractDescription(description: any): string | null {
  if (!description) return null
  if (typeof description === 'string') return description

  // ADF format – wyciągamy tekst z węzłów
  try {
    const texts: string[] = []
    const extractText = (node: any) => {
      if (node.type === 'text') texts.push(node.text)
      if (node.content) node.content.forEach(extractText)
    }
    extractText(description)
    return texts.join(' ')
  } catch {
    return null
  }
}

// Sprint może być tablicą lub obiektem zależnie od konfiguracji Jira
function extractSprint(sprint: any): string | undefined {
  if (!sprint) return undefined
  if (Array.isArray(sprint)) return sprint[0]?.name
  return sprint?.name
}

// ------ KONWERSJA DO DOKUMENTÓW ------

export function jiraIssuesToDocuments(issues: JiraIssue[]): Document[] {
  return issues.map(issue => ({
    id: crypto.randomUUID(),
    content: [
      `Jira ${issue.key}: ${issue.summary}`,
      issue.description ?? '(brak opisu)',
      `Status: ${issue.status}`,
      `Priorytet: ${issue.priority}`,
      `Przypisany: ${issue.assignee ?? 'nikt'}`,
      issue.sprint ? `Sprint: ${issue.sprint}` : '',
    ].filter(Boolean).join('\n'),
    metadata: {
      type:     'jira_issue',
      key:      issue.key,
      status:   issue.status,
      priority: issue.priority,
      url:      issue.url,
    },
    source:   'jira',
    sourceId: issue.id,
  }))
}
