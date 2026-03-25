-- ============================================================
-- MERIDIAN v2 – Tabele pamięci
-- Uruchom w Supabase SQL Editor PO schema.sql
-- ============================================================

-- ============================================================
-- TABELA: memories (długotrwała pamięć)
-- Przechowuje ważne fakty jako wektory
-- Gdy agent wywołuje save_to_memory("Jan jest tech leadem"),
-- ten fakt trafia tutaj jako embedding
-- ============================================================
create table if not exists memories (
  id          uuid primary key default gen_random_uuid(),
  content     text not null,              -- treść faktu
  embedding   vector(1536),              -- wektor OpenAI
  importance  float default 1.0,         -- waga 0-1
  user_id     text not null default 'anonymous',
  session_id  text default 'default',
  source      text default 'conversation', -- 'conversation' | 'ingestion' | 'manual'
  created_at  timestamptz default now()
);

-- Indeks wektorowy (HNSW) – przyspiesza wyszukiwanie podobieństwa
create index if not exists memories_embedding_idx
  on memories using hnsw (embedding vector_cosine_ops);

-- Indeks na user_id – szybkie pobieranie wspomnień konkretnego użytkownika
create index if not exists memories_user_idx on memories (user_id);

-- ============================================================
-- TABELA: entities (pamięć encji)
-- Śledzi osoby, projekty, tickety i co o nich wiemy
-- ============================================================
create table if not exists entities (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,             -- np. "Jan Kowalski", "PROJ-47"
  entity_type text not null,             -- 'person' | 'project' | 'ticket' | 'team' | 'other'
  facts       jsonb default '[]',        -- lista faktów jako JSON array
  user_id     text not null default 'anonymous',
  updated_at  timestamptz default now()
);

-- Unikalność: jedna encja o danej nazwie na użytkownika
create unique index if not exists entities_name_user_idx on entities (name, user_id);

-- ============================================================
-- TABELA: conversations (historia rozmów do persystencji)
-- Opcjonalna – krótkotrwała pamięć żyje w RAM,
-- ale możemy też zapisywać do bazy dla celów analitycznych
-- ============================================================
create table if not exists conversations (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null,
  user_id     text not null,
  role        text not null,             -- 'user' | 'assistant'
  content     text not null,
  agent_type  text,                      -- który agent odpowiedział
  created_at  timestamptz default now()
);

create index if not exists conversations_session_idx on conversations (session_id);
create index if not exists conversations_user_idx    on conversations (user_id);

-- ============================================================
-- FUNKCJA: match_memories
-- Wyszukiwanie wspomnień przez cosine similarity
-- Analogiczna do match_documents ale dla tabeli memories
-- ============================================================
create or replace function match_memories(
  query_embedding  vector(1536),
  match_threshold  float,
  match_count      int,
  filter_user_id   text default null
)
returns table (
  id          uuid,
  content     text,
  importance  float,
  user_id     text,
  session_id  text,
  similarity  float
)
language sql stable
as $$
  select
    memories.id,
    memories.content,
    memories.importance,
    memories.user_id,
    memories.session_id,
    1 - (memories.embedding <=> query_embedding) as similarity
  from memories
  where
    1 - (memories.embedding <=> query_embedding) > match_threshold
    and (filter_user_id is null or memories.user_id = filter_user_id)
  order by
    -- Sortuj po similarity * importance – ważniejsze fakty wyżej
    (1 - (memories.embedding <=> query_embedding)) * memories.importance desc
  limit match_count;
$$;

-- Wyłącz RLS (Row Level Security) dla uproszczenia
alter table memories      disable row level security;
alter table entities      disable row level security;
alter table conversations disable row level security;
