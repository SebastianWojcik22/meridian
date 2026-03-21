'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { AlertTriangle, CheckCircle, Info, ChevronDown, ChevronUp, GitPullRequest } from 'lucide-react'
import type { CodeReview, Severity } from '@/types'

// Demo data – rekruter widzi działający code review bez konfiguracji
const DEMO_REVIEWS: CodeReview[] = [
  {
    id: '1',
    prNumber: 47,
    prTitle: 'feat: add payment integration',
    prUrl: '#',
    score: 68,
    summary: 'PR zawiera 2 krytyczne problemy i 1 ostrzeżenie. Kod nie powinien trafić na produkcję bez poprawek.',
    issues: [
      {
        filePath: 'src/payments/checkout.ts',
        lineNumber: 47,
        severity: 'critical',
        problem: 'Próbujesz odczytać email użytkownika, ale użytkownik może nie istnieć (być null). Aplikacja wysypie się gdy niezalogowana osoba odwiedzi stronę płatności.',
        fix: 'if (!user) return redirect(\'/login\')\nconst email = user.email',
        explanation: 'TypeScript nie chroni przed null w runtime. Jeśli user nie jest zalogowany, user.email rzuci błąd "Cannot read property \'email\' of null".',
      },
      {
        filePath: 'src/payments/stripe.ts',
        lineNumber: 23,
        severity: 'critical',
        problem: 'Klucz API Stripe jest wpisany na twardo w kodzie. Każda osoba z dostępem do repozytorium może go odczytać i obciążyć twoje konto.',
        fix: 'const stripeKey = process.env.STRIPE_SECRET_KEY',
        explanation: 'Sekrety (hasła, klucze API) nigdy nie powinny trafiać do kodu źródłowego. Używamy zmiennych środowiskowych (.env) które nie są commitowane do GitHuba.',
      },
      {
        filePath: 'src/payments/webhook.ts',
        lineNumber: 89,
        severity: 'warning',
        problem: 'Brak obsługi błędów przy wywołaniu zewnętrznego API. Jeśli Stripe jest niedostępny, użytkownik dostanie biały ekran.',
        fix: 'try {\n  await stripe.charges.create(charge)\n} catch (err) {\n  logger.error(err)\n  return { success: false, message: \'Płatność tymczasowo niedostępna\' }\n}',
        explanation: 'Zewnętrzne API mogą być niedostępne. Zawsze owijamy wywołania sieciowe w try/catch i zwracamy czytelny komunikat błędu.',
      },
    ],
    status: 'open',
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: '2',
    prNumber: 45,
    prTitle: 'refactor: clean up user module',
    prUrl: '#',
    score: 94,
    summary: 'Dobrej jakości kod. Jedna drobna sugestia dotycząca nazewnictwa.',
    issues: [
      {
        filePath: 'src/users/user.service.ts',
        lineNumber: 12,
        severity: 'info',
        problem: 'Nazwa funkcji "getData" nie mówi co zwraca. Utrudnia czytanie kodu za 3 miesiące.',
        fix: 'async getUserProfile(userId: string): Promise<UserProfile>',
        explanation: 'Dobre nazwy funkcji dokumentują kod bez komentarzy. "getUserProfile" od razu mówi: pobierz profil użytkownika.',
      },
    ],
    status: 'resolved',
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  },
]

const SEVERITY_CONFIG: Record<Severity, { label: string; color: string; icon: React.ReactNode }> = {
  critical: { label: 'Krytyczny', color: 'bg-red-500/20 text-red-400 border-red-500/30',    icon: <AlertTriangle className="w-3 h-3" /> },
  warning:  { label: 'Ostrzeżenie', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30', icon: <AlertTriangle className="w-3 h-3" /> },
  info:     { label: 'Sugestia', color: 'bg-blue-500/20 text-blue-400 border-blue-500/30',   icon: <Info className="w-3 h-3" /> },
}

interface Props { isDemoMode: boolean }

export function CodeReviewPanel({ isDemoMode }: Props) {
  const reviews = DEMO_REVIEWS   // TODO: fetch from /api/code-reviews in live mode
  const [expanded, setExpanded] = useState<string | null>('1')

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">Automatyczny Code Review</h2>
          <p className="text-sm text-zinc-500">Uruchamia się automatycznie przy każdym nowym Pull Requeście</p>
        </div>
        <div className="flex gap-2">
          <Badge className="bg-red-500/20 text-red-400 border-red-500/30">
            {reviews.reduce((acc, r) => acc + r.issues.filter(i => i.severity === 'critical').length, 0)} krytyczne
          </Badge>
          <Badge className="bg-zinc-800 text-zinc-400">
            {reviews.length} PR-y przeanalizowane
          </Badge>
        </div>
      </div>

      <ScrollArea className="h-[calc(100vh-250px)]">
        <div className="space-y-3 pr-4">
          {reviews.map(review => (
            <Card key={review.id} className="bg-zinc-900 border-zinc-800">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <GitPullRequest className="w-4 h-4 text-zinc-500" />
                    <div>
                      <p className="text-sm font-medium text-white">PR #{review.prNumber}: {review.prTitle}</p>
                      <p className="text-xs text-zinc-500">{new Date(review.createdAt).toLocaleString('pl-PL')}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <ScoreCircle score={review.score} />
                    <Badge className={review.status === 'open' ? 'bg-amber-500/20 text-amber-400' : 'bg-green-500/20 text-green-400'}>
                      {review.status === 'open' ? 'Otwarte' : 'Rozwiązane'}
                    </Badge>
                    <button onClick={() => setExpanded(expanded === review.id ? null : review.id)}>
                      {expanded === review.id ? <ChevronUp className="w-4 h-4 text-zinc-500" /> : <ChevronDown className="w-4 h-4 text-zinc-500" />}
                    </button>
                  </div>
                </div>
                <p className="text-sm text-zinc-400 mt-2">{review.summary}</p>
              </CardHeader>

              {expanded === review.id && (
                <CardContent className="border-t border-zinc-800 pt-4 space-y-4">
                  {review.issues.map((issue, i) => (
                    <IssueCard key={i} issue={issue} />
                  ))}
                </CardContent>
              )}
            </Card>
          ))}
        </div>
      </ScrollArea>
    </div>
  )
}

// ------ Karta pojedynczego problemu ------

function IssueCard({ issue }: { issue: CodeReview['issues'][0] }) {
  const config = SEVERITY_CONFIG[issue.severity]

  return (
    <div className="border border-zinc-800 rounded-lg p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-zinc-500 font-mono">{issue.filePath}{issue.lineNumber ? `:${issue.lineNumber}` : ''}</p>
        </div>
        <Badge className={`${config.color} flex items-center gap-1 text-xs`}>
          {config.icon}
          {config.label}
        </Badge>
      </div>

      <div>
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-1">🔴 Problem</p>
        <p className="text-sm text-zinc-200">{issue.problem}</p>
      </div>

      <div>
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-1">💡 Rozwiązanie</p>
        <pre className="text-xs bg-zinc-950 border border-zinc-800 rounded-md p-3 text-green-400 overflow-x-auto font-mono">
          {issue.fix}
        </pre>
      </div>

      <div>
        <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide mb-1">📚 Wyjaśnienie</p>
        <p className="text-sm text-zinc-400">{issue.explanation}</p>
      </div>
    </div>
  )
}

// ------ Kółko z wynikiem jakości ------

function ScoreCircle({ score }: { score: number }) {
  const color = score >= 80 ? 'text-green-400' : score >= 60 ? 'text-amber-400' : 'text-red-400'
  return (
    <div className={`text-sm font-bold ${color}`}>{score}/100</div>
  )
}
