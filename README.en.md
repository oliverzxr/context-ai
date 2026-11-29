# ContextAI

[Português (Brasil)](README.md) · [Public demo](https://context-ai-flax.vercel.app) · [v1.0.0 candidate](docs/release-v1.md)

[![CI on main](https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-2563eb)](LICENSE)

ContextAI is a customer support inbox with inspectable evidence. The agent retrieves passages, cites its sources, and hands over a conversation when the knowledge base cannot answer. A human operator can take over, reply from the same inbox, or return control to the agent.

The published demo uses fictional data and extractive replies on Vercel Hobby and Supabase Free. The screenshots show the local release candidate.

![ContextAI inbox with a cited passage open](docs/screenshots/inbox.png)

[Entry](docs/screenshots/entry.png) · [Onboarding](docs/screenshots/private-onboarding.png) · [Data](docs/screenshots/data.png) · [Insights](docs/screenshots/insights.png) · [Mobile evidence](docs/screenshots/mobile-evidence.png)

## Try it

Open Avery’s conversation and select a citation. Start a new thread and ask “How long does standard shipping take?” followed by “What is the capital of Iceland?” to trigger a handoff. Take the conversation, send an operator reply, then resolve, archive, and restore the thread. Import a text-based PDF, TXT, or Markdown file in **Data** and use **Playground** to test a question without changing the queue or operational metrics.

In the local demo, go to **Integrations**, enable the web channel, and save the prefilled origin. Open the fictional store, start a chat, and request an operator. Take the web conversation in the Inbox and watch the reply arrive in the widget. [Widget screenshot](docs/screenshots/widget.png)

## Local setup

Use Node.js 24. The demo starts without API keys or external services.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000) or go directly to [the demo inbox](http://localhost:3000/demo). Embedded PostgreSQL runs through PGlite with data in `.data/contextai`. For native PostgreSQL with pgvector, run `docker compose up -d` and set `DATABASE_URL` from [the environment example](.env.example).

To test private accounts, use a separate Supabase Free project. Enable Email authentication and confirmation. Set **Authentication → URL Configuration → Site URL** to your test origin. Include `{{ .Token }}` in the **Confirm signup** and **Reset password** templates. The app accepts codes in the form. Self-hosted development can use Mailpit. Supabase’s default hosted SMTP only sends to project team members, so external signup requires authorized SMTP and a deliverability check. [Setup guide](docs/account-setup.md) · [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp)

Set `CONTEXTAI_AUTH_ENABLED=true`, `CONTEXTAI_AUTH_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` in Git-ignored `.env.local`. Public account hosting requires HTTPS and native PostgreSQL. The account BYOK flag is `CONTEXTAI_ACCOUNT_BYOK`. It requires a separate 32-byte base64url `CONTEXTAI_KEY_ENCRYPTION_KEY`. Verify and save a key in **Agent settings**. The local owner access token and environment Gemini key apply to legacy loopback-only modes. Private accounts use their own key for both generation and embeddings. [Gemini key setup](https://ai.google.dev/gemini-api/docs/api-key) · [Gemini plans](https://ai.google.dev/gemini-api/docs/pricing)

## Architecture

```mermaid
flowchart LR
    Visitor["Anonymous demo"] --> API["Next.js API"]
    Account["Verified account"] --> Auth["Supabase Auth"]
    Auth --> API
    API --> Scope["Workspace scope and RLS"]
    Scope --> Postgres["PostgreSQL + pgvector"]
    Widget["Embedded chat"] --> VisitorSession["Visitor session and limits"]
    VisitorSession --> API
    API --> Policy["Intent, language and fallback"]
    Policy --> RAG["Extraction, embeddings and retrieval"]
    RAG --> Postgres
    RAG --> Reply["Extractive reply or Gemini BYOK"]
    Reply --> Evidence["Validated citation references"]
    Evidence --> Inbox["Support inbox or isolated Playground"]
    Inbox --> Handoff["Human support and event history"]
```

- The server verifies the account and resolves its private workspace. Private data queries use a non-owner role with transaction-scoped row-level security. Demo sessions and private workspaces use separate entry points.
- The RAG pipeline extracts text, indexes passages and retrieves by workspace and embedding space. Switching the embedding model requires reindexing. Citation validation protects reference integrity. Citation coverage measures the presence of evidence references.
- Human handling pauses automated replies. Resolved threads can be archived and restored while preserving transcripts, citations, events, and metrics. Daily activity uses the browser’s time zone.
- Greetings, agent identity and explicit requests for a human use local policy. Factual questions use evidence retrieval with recent, relevant conversation context. Missing evidence can trigger transfer, offer support or return fallback copy.
- A scoped visitor token authorizes each embedded transcript. Allowed origins and CSP restrict framing. The web channel uses extractive responses over seeded fictional sources. Public demo hosting requires an explicit `CONTEXTAI_WEB_DEMO_ENABLED=true` flag.
- A workspace key is encrypted using AES-256-GCM and the workspace ID as associated data. Browsers receive status and a masked suffix. Upload limits, atomic quotas and a per-thread lease keep requests bounded.

[HTTP API](docs/api.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

## Tests and evaluation

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:auth
python scripts/evaluate.py --base-url http://localhost:3000 --output .data/evaluation.json
```

The Python runner checks retrieval, citation provenance, context, greetings, adversarial inputs and fallback. All 12 cases passed locally, with unchanged operational metrics. The account integration suite exercises the Supabase SDK against a local HTTP fixture. CI includes a native PostgreSQL and pgvector job.

The opt-in `npm run test:gemini -- --byok` exercises live RAG with synthetic documents using `GOOGLE_GENERATIVE_AI_API_KEY` from `.env.local`. To exercise the authenticated BYOK path, set `CONTEXT_TEST_LIVE_GEMINI=true` for the process and run `npm run test:auth:gemini`.

## Release limits

The public demo uses lexical retrieval and extractive replies. Hosted email delivery, HTTPS sessions, native database CI and public BYOK activation are release checks. PDFs require selectable text. Document filtering provides partial prompt-injection resistance. Teams, Google OAuth and billing are outside this candidate. [Release checklist](docs/release-v1.md)
