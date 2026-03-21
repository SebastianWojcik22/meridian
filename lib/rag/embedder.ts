// ============================================================
// EMBEDDER – Zamienia tekst na wektory i zapisuje do Supabase
//
// Co to jest embedding/wektor?
// Wyobraź sobie że każde zdanie ma swoją "lokalizację GPS" w przestrzeni
// 1536-wymiarowej. Zdania o podobnym znaczeniu są blisko siebie.
// "Sprint jest opóźniony" i "deadline nie zostanie osiągnięty" będą
// blisko siebie – mimo że nie mają wspólnych słów!
// ============================================================

import { OpenAIEmbeddings } from '@langchain/openai'
import { supabaseAdmin } from '@/lib/supabase/client'
import type { Document } from '@/types'

// OpenAI text-embedding-3-small: tani (~$0.02 za milion tokenów), szybki, wystarczająco dokładny
// text-embedding-3-large jest dokładniejszy ale 5x droższy – dla MVP small wystarczy
const embeddings = new OpenAIEmbeddings({
  model:          'text-embedding-3-small',
  openAIApiKey:   process.env.OPENAI_API_KEY,
  batchSize:      512,   // ile tekstów przetwarzamy na raz (max API)
  stripNewLines:  true,  // czyścimy nowe linie – poprawia jakość embeddingu
})

// ------ ZAPISYWANIE DOKUMENTÓW DO SUPABASE ------

export async function embedAndStore(documents: Document[]): Promise<void> {
  if (documents.length === 0) return

  console.log(`🔄 Tworzę embeddingi dla ${documents.length} dokumentów...`)

  // Wyciągamy same teksty (embedding potrzebuje tylko treści, nie metadanych)
  const texts = documents.map(d => d.content)

  // Wysyłamy do OpenAI – dostajemy tablicę wektorów (każdy to array 1536 liczb)
  const vectors = await embeddings.embedDocuments(texts)

  // Łączymy dokumenty z ich wektorami i zapisujemy do Supabase
  const rows = documents.map((doc, i) => ({
    id:        doc.id,
    content:   doc.content,
    embedding: vectors[i],   // 1536 liczb float
    metadata:  doc.metadata,
    source:    doc.source,
    source_id: doc.sourceId,
    project_id: doc.projectId,
  }))

  // upsert = insert + update (jeśli dokument już istnieje, zaktualizuj go)
  // onConflict: 'id' – jeśli ID już jest w bazie, nadpisz rekord
  const { error } = await supabaseAdmin
    .from('documents')
    .upsert(rows, { onConflict: 'id' })

  if (error) throw new Error(`Supabase upsert error: ${error.message}`)

  console.log(`✅ Zapisano ${documents.length} dokumentów do pgvector`)
}

// ------ TWORZENIE WEKTORA DLA JEDNEGO ZAPYTANIA ------
// Używane przy wyszukiwaniu – zamieniamy pytanie użytkownika na wektor

export async function embedQuery(query: string): Promise<number[]> {
  return embeddings.embedQuery(query)
}
