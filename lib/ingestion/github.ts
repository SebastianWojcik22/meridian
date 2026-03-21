// ============================================================
// GITHUB CONNECTOR
// Pobiera: issues, pull requesty, kod źródłowy z GitHub API
// Używa: @octokit/rest (oficjalny klient GitHub)
// ============================================================

import { Octokit } from '@octokit/rest'
import type { GitHubIssue, GitHubPR, GitHubFile, Document } from '@/types'

// Octokit to oficjalny klient GitHub API od samego GitHuba
const octokit = new Octokit({
  auth: process.env.GITHUB_TOKEN,
})

const OWNER = process.env.GITHUB_OWNER || ''
const REPO  = process.env.GITHUB_REPO  || ''

// ------ POBIERANIE ISSUES ------

export async function fetchGitHubIssues(): Promise<GitHubIssue[]> {
  const { data } = await octokit.issues.listForRepo({
    owner: OWNER,
    repo: REPO,
    state: 'all',           // otwarte i zamknięte
    per_page: 100,
    sort: 'updated',
    direction: 'desc',
  })

  // Filtrujemy PR-y (GitHub traktuje PR-y jako issues – rozróżniamy po pull_request)
  return data
    .filter(issue => !issue.pull_request)
    .map(issue => ({
      number:    issue.number,
      title:     issue.title,
      body:      issue.body ?? null,
      state:     issue.state as 'open' | 'closed',
      labels:    issue.labels.map(l => (typeof l === 'string' ? l : l.name ?? '')),
      assignee:  issue.assignee?.login ?? null,
      createdAt: issue.created_at,
      url:       issue.html_url,
    }))
}

// ------ POBIERANIE PULL REQUESTÓW ------

export async function fetchGitHubPRs(includeDiff = false): Promise<GitHubPR[]> {
  const { data } = await octokit.pulls.list({
    owner: OWNER,
    repo: REPO,
    state: 'all',
    per_page: 50,
    sort: 'updated',
    direction: 'desc',
  })

  const prs = await Promise.all(
    data.map(async pr => {
      let diff: string | undefined
      let files: GitHubFile[] | undefined

      // Pobieramy diff tylko gdy Code Review Agent tego potrzebuje
      // (żeby nie przeciążać GitHub API przy każdym odświeżeniu)
      if (includeDiff) {
        const filesData = await octokit.pulls.listFiles({
          owner: OWNER,
          repo: REPO,
          pull_number: pr.number,
        })
        files = filesData.data.map(f => ({
          filename:  f.filename,
          status:    f.status as GitHubFile['status'],
          patch:     f.patch,
          additions: f.additions,
          deletions: f.deletions,
        }))
        // Łączymy wszystkie patche w jeden tekst dla Claude
        diff = files.map(f => `--- ${f.filename} ---\n${f.patch ?? ''}`).join('\n\n')
      }

      return {
        number:    pr.number,
        title:     pr.title,
        body:      pr.body ?? null,
        state:     pr.merged_at ? 'merged' : pr.state as 'open' | 'closed',
        author:    pr.user?.login ?? 'unknown',
        createdAt: pr.created_at,
        url:       pr.html_url,
        diff,
        files,
      } satisfies GitHubPR
    })
  )

  return prs
}

// ------ KONWERSJA DO DOKUMENTÓW (format dla RAG) ------
// Zamieniamy dane GitHub na dokumenty które trafiają do pgvector

export function githubIssuesToDocuments(issues: GitHubIssue[]): Document[] {
  return issues.map(issue => ({
    id:       crypto.randomUUID(),
    // content to tekst który zostanie zamieniony na wektor
    // Im bardziej opisowy, tym lepiej AI będzie go rozumieć
    content: [
      `GitHub Issue #${issue.number}: ${issue.title}`,
      issue.body ?? '(brak opisu)',
      `Status: ${issue.state}`,
      `Etykiety: ${issue.labels.join(', ') || 'brak'}`,
      `Przypisany: ${issue.assignee ?? 'nikt'}`,
    ].join('\n'),
    metadata: {
      type:      'issue',
      number:    issue.number,
      state:     issue.state,
      url:       issue.url,
      createdAt: issue.createdAt,
    },
    source:   'github',
    sourceId: String(issue.number),
  }))
}

export function githubPRsToDocuments(prs: GitHubPR[]): Document[] {
  return prs.map(pr => ({
    id: crypto.randomUUID(),
    content: [
      `GitHub PR #${pr.number}: ${pr.title}`,
      pr.body ?? '(brak opisu)',
      `Status: ${pr.state}`,
      `Autor: ${pr.author}`,
    ].join('\n'),
    metadata: {
      type:      'pull_request',
      number:    pr.number,
      state:     pr.state,
      url:       pr.url,
      author:    pr.author,
      createdAt: pr.createdAt,
    },
    source:   'github',
    sourceId: `pr-${pr.number}`,
  }))
}
