# Meridian – AI Project Intelligence

> **Ask your project data any question. Get instant answers, automated code review, and weekly reports.**

Meridian connects to your existing tools (GitHub, Jira, Notion, Linear, Slack) and uses AI to give you real answers — based on your actual data, not guesswork.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![LangChain](https://img.shields.io/badge/LangGraph-1.x-green?style=for-the-badge)](https://langchain.com/)

---

## What it does – in plain English

Imagine hiring a very smart assistant. On day one, you give them access to everything: all your tickets in Jira, all your docs in Notion, all your code on GitHub, all your messages on Slack. They read everything and remember it all. From that moment, you can ask them anything about your project — and they answer based on **real data**, not memory or guesswork.

### 4 core features

**1. Chat – ask anything about your project**
> *"What's blocking Sprint 3?"* → "GitHub Issue #47 has been waiting for review for 5 days. Jira PROJ-23 is blocked by a staging environment issue."

**2. Automatic Code Review – triggered by every Pull Request**
Every time a developer opens a PR on GitHub, Meridian automatically analyzes the code. For each problem:
- 🔴 **What's wrong** – explained in plain language
- 💡 **How to fix it** – with corrected code
- 📚 **Why it matters** – so the developer learns, not just copy-pastes

**3. Automated Reports** – generated every Friday without anyone clicking anything

**4. Smart Alerts** – Slack notification when a critical issue is detected immediately, not in Friday's report

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| AI Agents | **LangGraph 1.x** (multi-agent graph) |
| LLM | **Anthropic Claude** (claude-sonnet-4-6) |
| Embeddings | OpenAI text-embedding-3-small |
| Vector DB | **Supabase pgvector** (PostgreSQL) |
| RAG | LangChain retriever + cosine similarity search |
| Observability | **LangSmith** (full agent tracing) |
| UI | shadcn/ui + Tailwind + Recharts |
| Integrations | GitHub, Jira, Notion, Linear, Slack |
| Deploy | Vercel |

### Agent Architecture

```
User Question → Router → Researcher (RAG) → Analyst → [Code Review?] → Reporter → Alerter
```

---

## Setup

```bash
git clone https://github.com/yourusername/meridian
cd meridian
npm install --legacy-peer-deps
cp .env.example .env.local   # fill in your API keys
npm run dev
```

Run the Supabase schema once: copy `supabase/schema.sql` into Supabase SQL Editor.

See `.env.example` for all required environment variables.

---

## Project Structure

```
meridian/
├── app/api/           ← chat, ingest, metrics, reports, webhook
├── components/        ← chat, dashboard, code-review, reports panels
├── lib/
│   ├── agents/        ← LangGraph orchestrator (6 agent nodes)
│   ├── ingestion/     ← GitHub, Notion, Jira, Linear, Slack connectors
│   ├── rag/           ← embedder + pgvector retriever
│   └── supabase/      ← database client
├── types/             ← TypeScript interfaces
└── supabase/schema.sql
```
