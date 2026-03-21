-- ============================================================
-- MERIDIAN – Schemat bazy danych Supabase
-- Uruchom to jednorazowo w Supabase SQL Editor
-- ============================================================

-- Włącz rozszerzenie pgvector (obsługa wektorów/embeddings)
create extension if not exists vector;

-- ============================================================
-- TABELA: documents
-- Przechowuje wszystkie dane z GitHub, Notion, Jira, Linear, Slack
-- jako tekst + wektor (embedding) do wyszukiwania semantycznego
-- ============================================================
create table if not exists documents (
  id           uuid primary key default gen_random_uuid(),
  content      text not null,                    -- treść dokumentu (issue, PR, strona Notion, kod...)
  embedding    vector(1536),                     -- wektor OpenAI text-embedding-3-small (1536 wymiarów)
  metadata     jsonb default '{}',               -- dodatkowe info: source, url, type, project_id...
  source       text not null,                    -- skąd pochodzi: 'github' | 'notion' | 'jira' | 'linear' | 'slack'
  source_id    text,                             -- ID oryginalne w źródle (np. numer issue na GitHub)
  project_id   text,                             -- do którego projektu należy
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);

-- ============================================================
-- TABELA: code_reviews
-- Wyniki automatycznej analizy kodu przez Code Review Agenta
-- ============================================================
create table if not exists code_reviews (
  id           uuid primary key default gen_random_uuid(),
  pr_number    integer,                          -- numer Pull Requesta na GitHub
  pr_title     text,
  pr_url       text,
  file_path    text,                             -- który plik był analizowany
  severity     text,                             -- 'critical' | 'warning' | 'info'
  problem      text not null,                    -- opis problemu (po ludzku)
  fix          text,                             -- proponowany kod naprawy
  explanation  text,                             -- wyjaśnienie dlaczego to problem
  status       text default 'open',             -- 'open' | 'resolved' | 'dismissed'
  project_id   text,
  created_at   timestamptz default now()
);

-- ============================================================
-- TABELA: reports
-- Wygenerowane raporty (weekly, sprint, risk)
-- ============================================================
create table if not exists reports (
  id           uuid primary key default gen_random_uuid(),
  type         text not null,                    -- 'weekly' | 'sprint' | 'risk' | 'code_quality'
  title        text not null,
  content      jsonb not null,                   -- pełna treść raportu jako JSON
  project_id   text,
  created_at   timestamptz default now()
);

-- ============================================================
-- TABELA: alerts
-- Historia alertów wysłanych na Slack
-- ============================================================
create table if not exists alerts (
  id           uuid primary key default gen_random_uuid(),
  type         text not null,                    -- 'code_critical' | 'sprint_risk' | 'blocker'
  message      text not null,
  severity     text not null,                    -- 'critical' | 'warning' | 'info'
  sent_to      text,                             -- channel ID na Slack
  project_id   text,
  created_at   timestamptz default now()
);

-- ============================================================
-- INDEKS: przyspiesza wyszukiwanie wektorowe (HNSW algorithm)
-- Bez tego wyszukiwanie byłoby bardzo wolne przy dużej ilości danych
-- ============================================================
create index if not exists documents_embedding_idx
  on documents using hnsw (embedding vector_cosine_ops);

-- ============================================================
-- FUNKCJA: match_documents
-- Serce systemu RAG – szuka dokumentów podobnych do pytania
-- Cosine similarity = miara podobieństwa między wektorami (0-1)
-- Im bliżej 1, tym bardziej podobne znaczeniowo
-- ============================================================
create or replace function match_documents(
  query_embedding  vector(1536),   -- wektor pytania użytkownika
  match_threshold  float,          -- minimalne podobieństwo (np. 0.5)
  match_count      int,            -- ile dokumentów zwrócić (np. 10)
  filter_source    text default null,   -- opcjonalnie: tylko z 'github' lub 'jira'
  filter_project   text default null    -- opcjonalnie: tylko z konkretnego projektu
)
returns table (
  id          uuid,
  content     text,
  metadata    jsonb,
  source      text,
  similarity  float
)
language sql stable
as $$
  select
    documents.id,
    documents.content,
    documents.metadata,
    documents.source,
    1 - (documents.embedding <=> query_embedding) as similarity
  from documents
  where
    1 - (documents.embedding <=> query_embedding) > match_threshold
    and (filter_source is null or documents.source = filter_source)
    and (filter_project is null or documents.project_id = filter_project)
  order by documents.embedding <=> query_embedding
  limit match_count;
$$;

-- ============================================================
-- RLS (Row Level Security) – wyłączone dla uproszczenia
-- W produkcji włącz i dodaj polityki dostępu per user
-- ============================================================
alter table documents disable row level security;
alter table code_reviews disable row level security;
alter table reports disable row level security;
alter table alerts disable row level security;
