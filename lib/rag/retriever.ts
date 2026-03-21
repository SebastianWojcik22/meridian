// ============================================================
// RETRIEVER – Wyszukuje dokumenty podobne do pytania użytkownika
//
// Jak to działa krok po kroku:
// 1. Użytkownik pyta: "Co blokuje sprint?"
// 2. Zamieniamy pytanie na wektor (1536 liczb)
// 3. Szukamy w pgvector dokumentów z najbliższym wektorem
// 4. Zwracamy top-K dokumentów (np. 8 najbardziej podobnych)
// 5. Te dokumenty trafiają do Claude jako kontekst
// ============================================================

import { embedQuery } from './embedder'
import { supabaseAdmin } from '@/lib/supabase/client'
import type { Document, DataSource } from '@/types'

interface RetrieveOptions {
  matchThreshold?: number    // minimalne podobieństwo 0-1 (domyślnie 0.5)
  matchCount?:     number    // ile dokumentów zwrócić (domyślnie 8)
  filterSource?:   DataSource  // tylko z jednego źródła (np. tylko 'github')
  filterProject?:  string    // tylko dla konkretnego projektu
}

// ------ GŁÓWNA FUNKCJA WYSZUKIWANIA ------

export async function retrieve(
  query: string,
  options: RetrieveOptions = {}
): Promise<Document[]> {
  const {
    matchThreshold = 0.5,
    matchCount     = 8,
    filterSource,
    filterProject,
  } = options

  // Krok 1: zamień pytanie na wektor
  const queryEmbedding = await embedQuery(query)

  // Krok 2: wywołaj funkcję SQL którą zdefiniowaliśmy w schema.sql
  // match_documents szuka dokumentów przez cosine similarity
  const { data, error } = await supabaseAdmin.rpc('match_documents', {
    query_embedding:  queryEmbedding,
    match_threshold:  matchThreshold,
    match_count:      matchCount,
    filter_source:    filterSource ?? null,
    filter_project:   filterProject ?? null,
  })

  if (error) throw new Error(`RAG retrieval error: ${error.message}`)

  // Mapujemy wyniki do naszego typu Document
  return (data ?? []).map((row: any): Document => ({
    id:         row.id,
    content:    row.content,
    metadata:   row.metadata,
    source:     row.source,
    similarity: row.similarity,   // np. 0.87 = 87% podobny
  }))
}

// ------ FORMATOWANIE KONTEKSTU DLA CLAUDE ------
// Zamieniamy listę dokumentów w czytelny tekst dla AI

export function formatContext(documents: Document[]): string {
  if (documents.length === 0) return 'Brak powiązanych dokumentów w bazie wiedzy.'

  return documents
    .map((doc, i) => [
      `[${i + 1}] Źródło: ${doc.source.toUpperCase()} (podobieństwo: ${((doc.similarity ?? 0) * 100).toFixed(0)}%)`,
      doc.content,
    ].join('\n'))
    .join('\n\n---\n\n')
}

// ------ DEMO MODE RETRIEVER ------
// Zwraca przykładowe dane gdy nie ma połączenia z Supabase

export async function retrieveDemo(query: string): Promise<Document[]> {
  // Proste keyword matching dla trybu demo (bez wektorów)
  const q = query.toLowerCase()

  const demoData: Document[] = [
    {
      id: '1',
      content: 'GitHub Issue #47: Integracja płatności – czeka na code review od 5 dni\nStatus: open\nAssignee: jan.kowalski',
      metadata: { type: 'issue', number: 47, url: '#' },
      source: 'github',
      similarity: 0.9,
    },
    {
      id: '2',
      content: 'Jira PROJ-23: Backend API dla modułu raportów\nStatus: In Progress\nPriorytet: High\nSprint: Sprint 3',
      metadata: { type: 'jira_issue', key: 'PROJ-23' },
      source: 'jira',
      similarity: 0.85,
    },
    {
      id: '3',
      content: 'Notion: Specyfikacja Sprint 3\nCel: wdrożenie modułu płatności i raportów\nDeadline: 28 marca 2026',
      metadata: { type: 'notion_page', title: 'Specyfikacja Sprint 3' },
      source: 'notion',
      similarity: 0.8,
    },
    {
      id: '4',
      content: 'Linear ENG-15: Deploy na staging blokuje QA team\nStatus: In Progress\nPriorytet: Urgent',
      metadata: { type: 'linear_issue', identifier: 'ENG-15' },
      source: 'linear',
      similarity: 0.75,
    },
  ]

  // Zwróć pierwsze 3 pasujące dokumenty
  return demoData.filter(d =>
    q.includes('sprint') || q.includes('blok') || q.includes('issue') ||
    d.content.toLowerCase().includes(q.split(' ')[0])
  ).slice(0, 3)
}
