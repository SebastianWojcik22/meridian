// ============================================================
// MERIDIAN – Wspólne typy TypeScript
// Każdy interface opisuje kształt danych w konkretnym miejscu
// ============================================================

// ------ ŹRÓDŁA DANYCH ------

export type DataSource = 'github' | 'notion' | 'jira' | 'linear' | 'slack'

// Dokument po ingestion (zapisany w Supabase)
export interface Document {
  id: string
  content: string
  metadata: Record<string, unknown>
  source: DataSource
  sourceId?: string
  projectId?: string
  similarity?: number        // wypełniane przy wyszukiwaniu RAG
}

// ------ GITHUB ------

export interface GitHubIssue {
  number: number
  title: string
  body: string | null
  state: 'open' | 'closed'
  labels: string[]
  assignee: string | null
  createdAt: string
  url: string
}

export interface GitHubPR {
  number: number
  title: string
  body: string | null
  state: 'open' | 'closed' | 'merged'
  author: string
  createdAt: string
  url: string
  diff?: string              // zmiany kodu (dla Code Review Agenta)
  files?: GitHubFile[]
}

export interface GitHubFile {
  filename: string
  status: 'added' | 'removed' | 'modified'
  patch?: string             // diff konkretnego pliku
  additions: number
  deletions: number
}

// ------ NOTION ------

export interface NotionPage {
  id: string
  title: string
  content: string
  url: string
  lastEdited: string
}

// ------ JIRA ------

export interface JiraIssue {
  id: string
  key: string                // np. "PROJ-123"
  summary: string
  description: string | null
  status: string             // "To Do" | "In Progress" | "Done" etc.
  priority: string
  assignee: string | null
  sprint?: string
  url: string
}

// ------ LINEAR ------

export interface LinearIssue {
  id: string
  identifier: string         // np. "ENG-42"
  title: string
  description: string | null
  state: string
  priority: number           // 0=none, 1=urgent, 2=high, 3=medium, 4=low
  assignee: string | null
  url: string
}

// ------ CODE REVIEW ------

export type Severity = 'critical' | 'warning' | 'info'

// Pojedynczy problem znaleziony w kodzie
export interface CodeIssue {
  filePath: string
  lineNumber?: number
  severity: Severity
  problem: string            // opis problemu po ludzku
  fix: string                // proponowany poprawiony kod
  explanation: string        // dlaczego to jest problem i jak działa fix
}

// Pełny wynik code review dla jednego PR
export interface CodeReview {
  id: string
  prNumber: number
  prTitle: string
  prUrl: string
  issues: CodeIssue[]
  summary: string            // ogólne podsumowanie jakości kodu
  score: number              // 0-100, gdzie 100 = idealny kod
  status: 'open' | 'resolved' | 'dismissed'
  projectId?: string
  createdAt: string
}

// ------ CHAT ------

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: Document[]       // dokumenty użyte do odpowiedzi (cytaty)
  createdAt: string
}

// ------ DASHBOARD ------

export interface ProjectMetrics {
  sprintVelocity: number
  openIssues: number
  openPRs: number
  blockers: number
  codeQualityScore: number   // 0-100 (średnia z ostatnich code review)
  criticalCodeIssues: number
  riskLevel: 'low' | 'medium' | 'high' | 'critical'
  lastUpdated: string
}

// ------ RAPORTY ------

export type ReportType = 'weekly' | 'sprint' | 'risk' | 'code_quality'

export interface Report {
  id: string
  type: ReportType
  title: string
  content: {
    summary: string
    highlights: string[]
    risks: string[]
    codeQuality?: string
    recommendations: string[]
  }
  projectId?: string
  createdAt: string
}

// ------ ALERTY ------

export interface Alert {
  id: string
  type: 'code_critical' | 'sprint_risk' | 'blocker' | 'deadline'
  message: string
  severity: Severity
  sentTo?: string
  projectId?: string
  createdAt: string
}

// ------ AGENT STATE (LangGraph) ------
// Stan przekazywany między węzłami agenta

export interface AgentState {
  messages: ChatMessage[]
  query: string              // pytanie użytkownika
  context: Document[]        // dokumenty znalezione przez RAG
  analysis?: string          // wynik węzła Analyst
  codeReview?: CodeIssue[]   // wynik węzła CodeReview
  report?: string            // wynik węzła Reporter
  shouldAlert: boolean       // czy Alerter ma wysłać powiadomienie
  projectId?: string
  isDemoMode: boolean        // tryb demo (bez prawdziwych API)
}

// ------ KONFIGURACJA PROJEKTU ------

export interface ProjectConfig {
  id: string
  name: string
  github?: { owner: string; repo: string }
  notion?: { databaseId: string }
  jira?: { projectKey: string }
  linear?: { teamId: string }
  slack?: { channelId: string }
}
