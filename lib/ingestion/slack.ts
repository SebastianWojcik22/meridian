// ============================================================
// SLACK CONNECTOR
// Pobiera: wiadomości z kanałów Slack przez Web API
// Używa: fetch bezpośrednio (Slack Web API jest proste)
// ============================================================

import type { Document } from '@/types'

const SLACK_API = 'https://slack.com/api'
const TOKEN     = process.env.SLACK_BOT_TOKEN || ''
const CHANNEL   = process.env.SLACK_CHANNEL_ID || ''

async function slackGet(method: string, params: Record<string, string> = {}) {
  const url = new URL(`${SLACK_API}/${method}`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })
  const json = await res.json()
  if (!json.ok) throw new Error(`Slack API error: ${json.error}`)
  return json
}

// ------ POBIERANIE WIADOMOŚCI ------

export async function fetchSlackMessages(limit = 200): Promise<Document[]> {
  // Pobieramy historię kanału – ostatnie 200 wiadomości
  const data = await slackGet('conversations.history', {
    channel:  CHANNEL,
    limit:    String(limit),
  })

  // Pomijamy wiadomości botów i systemowe – chcemy tylko ludzkie rozmowy
  const messages = data.messages.filter(
    (m: any) => m.type === 'message' && !m.bot_id && m.text?.trim()
  )

  return messages.map((msg: any): Document => ({
    id: crypto.randomUUID(),
    content: `Slack: ${msg.text}`,
    metadata: {
      type:      'slack_message',
      ts:        msg.ts,
      user:      msg.user ?? 'unknown',
      channelId: CHANNEL,
    },
    source:   'slack',
    sourceId: msg.ts,
  }))
}

// ------ WYSYŁANIE ALERTÓW NA SLACK ------
// Używane przez Alert Agenta gdy wykryje krytyczny problem

export async function sendSlackAlert(message: string, severity: 'critical' | 'warning' | 'info') {
  const emoji = { critical: '🚨', warning: '⚠️', info: 'ℹ️' }[severity]

  await fetch(`${SLACK_API}/chat.postMessage`, {
    method: 'POST',
    headers: {
      Authorization:  `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      channel: CHANNEL,
      text:    `${emoji} *Meridian Alert*\n${message}`,
    }),
  })
}
