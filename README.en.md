# ContextAI

[Português (Brasil)](README.md) · [Public demo](https://context-ai-flax.vercel.app) · [v1.0.0 candidate](docs/release-v1.md) · [Roadmap](docs/roadmap.md#english-summary) · [Interview guide (PT-BR)](docs/entrevista.md)

[MIT license](LICENSE) · [CI history](https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml)

ContextAI is a customer support inbox with inspectable evidence. The agent retrieves passages, cites its sources, and hands over a conversation when the knowledge base cannot answer. A human operator can take over, reply from the same inbox, or return control to the agent.

ContextAI reduces switching between the knowledge base and the customer conversation. Operators can inspect the evidence used by the agent and take over in the same transcript.

| Environment | Availability |
| --- | --- |
| Published demo | Vercel Hobby and Supabase Free. Fictional data, guest access, and extractive replies without a Gemini key. |
| Public candidate | The candidate adds an isolated Playground, archiving, and operational settings. The screenshots show this version. |
| Private staging | Supabase Auth, Gemini BYOK, and an owner-authenticated widget preview on localhost. Core flows were verified with fictional data. |
| Experimental and planned | Public generative chat, signup, and BYOK have separate release gates. See the [roadmap](docs/roadmap.md#english-summary) for planned milestones. |

![ContextAI inbox with a cited passage open](docs/screenshots/inbox.png)

[Entry](docs/screenshots/entry.png) · [Agent](docs/screenshots/agent.png) · [Insights](docs/screenshots/insights.png) · [Mobile recovery](docs/screenshots/recovery-mobile.png) · [Mobile inbox](docs/screenshots/mobile-inbox.png)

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

Use the Git-ignored `.env.local` for the staging Supabase connection. Enable account BYOK and the owner-only widget preview independently through `.env.staging.local`. Save a key in **Agent settings → AI provider**. Private accounts use their workspace key for generation and for a fixed 768-dimensional Gemini Embedding 2 index. The legacy loopback modes use separate local data. [Staging setup and restart commands](docs/account-setup.md) · [Gemini key setup](https://ai.google.dev/gemini-api/docs/api-key) · [Gemini plans](https://ai.google.dev/gemini-api/docs/pricing)

## Architecture

Next.js and React with TypeScript for the UI and API, Zod for input validation, Tailwind CSS and Lucide for the interface, PostgreSQL with pgvector for persistence and retrieval, and the Vercel AI SDK for Gemini. PGlite supplies the standalone local database option.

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
- The RAG pipeline extracts and indexes text, then retrieves by workspace and embedding space. Gemini separates supported facts and gaps in a structured reply. The server checks source quotes and numeric details, assigns markers, and stores citations with the transcript. A handoff can preserve a cited partial answer. Presence of citations has limited value as a measure of factual accuracy.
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

The Python runner checks retrieval, citation provenance, context, greetings, adversarial inputs and fallback in extractive mode. The opt-in Gemini suite also covers compound questions with partial evidence. The account integration suite exercises the Supabase SDK against a local HTTP fixture. CI includes a native PostgreSQL and pgvector job. [Candidate results](docs/release-v1.md)

All three manual RAG regressions passed in 4.42 to 4.64 s on private staging. The maintainer observed 4 to 6 s for human replies and closure to reach the widget. A separate PostgreSQL benchmark reduced the median scope transaction from 753 to 602 ms. That warmed transaction represents a different measurement from end-to-end chat latency. [Performance methodology and measurements](docs/desempenho.md)

The opt-in `npm run test:gemini -- --byok` exercises live RAG with synthetic documents using `GOOGLE_GENERATIVE_AI_API_KEY` from `.env.local`. To exercise the authenticated BYOK path, set `CONTEXT_TEST_LIVE_GEMINI=true` for the process and run `npm run test:auth:gemini`.

## Release limits

The public demo uses lexical retrieval and extractive replies. Email confirmation and password recovery were verified manually against real Supabase and SMTP. Public signup, public BYOK and external generative chat remain disabled. The staging widget requires the owner's authenticated session on the loopback instance and keeps citations, source details and security events in the operator-facing interfaces. PDFs require selectable text. Document filtering and security signals provide partial prompt-injection resistance. [Release checklist and test results](docs/release-v1.md)
