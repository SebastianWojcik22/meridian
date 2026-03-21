// ============================================================
// NOTION CONNECTOR
// Pobiera: strony i dokumenty z Notion workspace
// Używa: @notionhq/client (oficjalny klient Notion)
// ============================================================

import { Client } from '@notionhq/client'
import type { Document, NotionPage } from '@/types'

const notion = new Client({ auth: process.env.NOTION_API_KEY })
const DATABASE_ID = process.env.NOTION_DATABASE_ID || ''

// ------ POBIERANIE STRON Z BAZY DANYCH ------

export async function fetchNotionPages(): Promise<NotionPage[]> {
  const pages: NotionPage[] = []

  // Notion zwraca dane stronicami (max 100 na raz) – obsługujemy cursor
  let cursor: string | undefined

  do {
    const response = await (notion.databases as any).query({
      database_id: DATABASE_ID,
      start_cursor: cursor,
      page_size: 100,
    })

    for (const page of response.results) {
      if (page.object !== 'page') continue

      // Wyciągamy tytuł strony (w Notion każda strona ma property "Name" lub "Title")
      const props = (page as any).properties
      const titleProp = props?.Name ?? props?.Title ?? props?.title
      const title = titleProp?.title?.[0]?.plain_text ?? 'Bez tytułu'

      // Pobieramy pełną treść strony (bloki)
      const content = await fetchPageContent(page.id)

      pages.push({
        id:         page.id,
        title,
        content,
        url:        (page as any).url ?? '',
        lastEdited: (page as any).last_edited_time ?? '',
      })
    }

    cursor = response.has_more ? (response.next_cursor ?? undefined) : undefined
  } while (cursor)

  return pages
}

// ------ POBIERANIE TREŚCI STRONY (bloki tekstu) ------
// Notion przechowuje treść jako bloki (paragraf, nagłówek, lista itd.)
// Zamieniamy je na czysty tekst dla RAG

async function fetchPageContent(pageId: string): Promise<string> {
  const blocks = await notion.blocks.children.list({ block_id: pageId })
  const lines: string[] = []

  for (const block of blocks.results) {
    const b = block as any
    const type = b.type

    // Wyciągamy tekst z różnych typów bloków Notion
    const richText = b[type]?.rich_text
    if (richText) {
      const text = richText.map((t: any) => t.plain_text).join('')
      if (text.trim()) lines.push(text)
    }
  }

  return lines.join('\n')
}

// ------ KONWERSJA DO DOKUMENTÓW ------

export function notionPagesToDocuments(pages: NotionPage[]): Document[] {
  return pages.map(page => ({
    id: crypto.randomUUID(),
    content: [
      `Notion: ${page.title}`,
      page.content || '(pusta strona)',
    ].join('\n'),
    metadata: {
      type:       'notion_page',
      title:      page.title,
      url:        page.url,
      lastEdited: page.lastEdited,
    },
    source:   'notion',
    sourceId: page.id,
  }))
}
