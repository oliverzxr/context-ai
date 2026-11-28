# ContextAI

ContextAI is an evidence-first support inbox. It answers questions from a company’s knowledge base, shows which passages support each reply, and sends questions it cannot answer to a human queue.

[Open the live demo](https://context-ai-flax.vercel.app)

![ContextAI inbox with a conversation and its cited evidence](docs/screenshots/inbox.png)

## Try the demo

The published portfolio demo runs on Vercel Hobby and Supabase Free using fictional data and extractive replies. The screenshots below show the current local version.

Install [Node.js 24](https://nodejs.org/) and run the following commands from the repository root.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The demo starts without an API key, Docker, or a database service. PostgreSQL runs inside the Node.js process through PGlite and stores data in `.data/contextai`. Each browser session gets its own workspace. Fieldwork Supply, its customers, and its policies are fictional examples.

1. Open Avery’s conversation and select the numbered citation to inspect the passage.
2. Start a new conversation and ask “How long does standard shipping take?” to see a streamed, cited reply.
3. Ask “What is the capital of Iceland?” in an open thread. The agent records a knowledge gap and moves the thread to **Awaiting human**.
4. Take the thread, send a human reply, resolve it, and check **Insights** for the updated counts. The customer panel includes an activity history.
5. In **Data**, open an indexed passage or drop a PDF, TXT, or Markdown file. Use **Playground** to test a question and inspect retrieved passages, citations, and latency in isolation from the support queue.

[Mobile evidence drawer](docs/screenshots/mobile-evidence.png) · [Data library](docs/screenshots/data.png) · [Playground](docs/screenshots/playground.png)

![Support activity calculated from the demo workspace after an operator resolves a thread](docs/screenshots/insights.png)

## Architecture

```mermaid
flowchart LR
    Browser["Inbox, Data, Insights, Agent, Playground"] --> API["Next.js route handlers"]
    API --> Session["Cookie session, Zod, quotas"]
    Session --> Ingest["Extract and split PDF, TXT, or Markdown"]
    Session --> Chat["Retrieve evidence and stream a reply"]
    Session --> Inbox["Thread state and workspace metrics"]
    Ingest --> Embed["Local vectors or Gemini embeddings"]
    Chat --> Embed
    Embed --> DB["PostgreSQL and pgvector"]
    Inbox --> DB
    Chat --> Generate["Local excerpts or Vercel AI SDK"]
    Generate --> Commit["Validate citations and commit the turn"]
    Commit --> DB
```

| Boundary | Design |
| --- | --- |
| Knowledge | Text-based PDF extraction preserves page numbers. Ingestion groups paragraphs and uses bounded overlapping windows for long paragraphs. SQL commits the document and its passages together. |
| Retrieval | Exact cosine top-k is scoped by workspace and vector space. Changing the generation model preserves existing vectors. In local Gemini mode, reindex in Data after a change to the embedding model. |
| Chat | Streams provisional deltas as newline-delimited JSON. The final event contains the committed thread and clickable citation snapshots. A short database lease serializes competing turns. |
| Handoff | Threads can be open, awaiting human, in human support, or resolved. Human support suspends generation and preserves visitor and operator messages. State changes and their history commit together. |
| Analytics | SQL counts conversation states, agent replies with citations, insufficient-evidence replies, and message activity on seven UTC days. Citation coverage measures how many completed agent replies cite evidence. |
| Playground | Runs the same retrieval and answer pipeline with an optional instruction draft and short test history. It returns evidence, model identifiers, and timing without writing support messages or events. |

The UI uses Next.js 16.4, React 19.3, and Inter. Component styles use CSS tokens for the Dark, Light, and System themes. The inbox keeps the source excerpt beside the reply on desktop and gives evidence its own view on mobile. The lockfile pins the installed versions. TypeScript 6.0.3 keeps the Next.js lint integration compatible with typescript-eslint. [Next.js installation and compatibility](https://nextjs.org/docs/app/getting-started/installation) · [TypeScript 7 migration notes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)

`npm run build` uses Turbopack's native CSS support and imports Tailwind's static Preflight stylesheet. The previous PostCSS worker exited before connecting to Turbopack in local Windows builds. The component styles only needed the reset and a visually hidden utility, so the build no longer starts that worker. [Turbopack CSS support](https://nextjs.org/docs/app/api-reference/turbopack) · [Tailwind Preflight](https://tailwindcss.com/docs/preflight)

## PostgreSQL and Supabase

Run `docker compose up -d` for local PostgreSQL 17 with pgvector. Copy `.env.example` to `.env.local`, set the example local `DATABASE_URL`, and restart Next.js. The application initializes the private `contextai` schema and pgvector extension on first use. Use a fresh project or a database where `vector` is already installed in the `extensions` schema.

For serverless hosting, use a dedicated **Supabase Free** project and its Supavisor transaction pooler on port 6543. ContextAI verifies the server hostname and certificate chain using the published Supabase root CA, and uses unnamed queries with bound parameters. Connect with a database role that can initialize the schema. The same query and transaction interfaces run against PGlite and native PostgreSQL. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Supabase TLS verification](https://supabase.com/docs/guides/platform/ssl-enforcement) · [Supabase Free limits](https://supabase.com/pricing) · [PGlite extensions](https://pglite.dev/extensions/)

## AI modes

| `AI_MODE` | Embeddings | Answers | Intended use |
| --- | --- | --- | --- |
| `demo` | Local hashed keywords with a small synonym map | Quotes matching sentences | Zero-credential portfolio walkthrough |
| `gemini` | Gemini Embedding 2, 768 dimensions by default | Gemini 3.1 Flash-Lite by default | Controlled local testing with an environment key |
| `byok` | Same embedding pipeline, using the workspace key | Gemini 3.1 Flash-Lite or 3.5 Flash-Lite, subject to project availability | Controlled local testing with an encrypted key per workspace |

For generative RAG, use a separate database or data directory. Configure a random `CONTEXTAI_LOCAL_ACCESS_TOKEN` of at least 32 characters in the ignored `.env.local` and start with `npm run dev -- --hostname 127.0.0.1`. Open **Agent settings** and unlock the workspace with that token.

- For `AI_MODE=gemini`, configure `GOOGLE_GENERATIVE_AI_API_KEY` in `.env.local`. Use **Test connection** to verify generation and embeddings.
- For `AI_MODE=byok`, configure a separate `CONTEXTAI_KEY_ENCRYPTION_KEY` generated from 32 random bytes encoded as base64url. In **Agent settings**, select a generation model and **Verify and save** your Gemini key. You can replace or remove it there. Keep the encryption key private and stable to retain access to saved credentials.
- Create your Gemini key from an eligible Google AI Studio project with billing disabled. Confirm model availability in your project and use fictional data for free-tier experiments. Reply instructions, tone, and language apply to generative runs. [Create a Gemini API key](https://aistudio.google.com/apikey) · [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)

### Verify Gemini on the free tier

With a free-project key in the ignored `.env.local`, run `npm run build` and `npm run test:gemini -- --byok`. The opt-in smoke test creates an in-memory workspace, checks the local access gate, verifies and saves a credential, indexes two fictional policies, and checks a streamed citation, contextual follow-up, and persisted human handoff. It removes the workspace credential at the end. Use `npm run test:gemini` to exercise the environment-key mode instead.

## Security and operating limits

- Workspace sessions use randomly generated opaque cookies. Only their hashes are stored. Workspace scope is included in reads and writes and enforced in parent-child foreign keys. The application uses server-side database access. RLS is enabled without public policies.
- Gemini modes are loopback-only and require a local owner token. BYOK encrypts each workspace key with AES-256-GCM and binds it to the workspace ID. The UI only receives connection metadata. Vercel and explicit public-demo configurations always use demo mode.
- Retrieved passages are untrusted data. The importer filters obvious instruction-like content, generation has no tools, and the response processor accepts only paragraphs that cite assigned source IDs. A valid citation ID establishes provenance. Checking whether every claim follows from the evidence still requires evaluation.
- Files are limited to 2 MB, 25 PDF pages, 24,000 characters, and 48 passages. A workspace can hold 10 documents, 50 conversations, and 60 messages per thread. Model calls have input bounds, a generation timeout, a 500-token output cap, and no SDK retries.
- Per-workspace write limits are enforced in PostgreSQL. Vercel automatically applies public limits. Demo mode allows up to 16 new workspaces, 240 replies, and 10 uploads per hour across the app. Generative mode allows 4 chat turns per minute, 16 per hour, and 48 per day. It also caps uploads at 2 per minute, 4 per hour, and 8 per day, with up to 96 document passages embedded per day. Public sessions expire after seven days. Expired data is removed when new workspaces are created.
- Historical citations store source excerpts. Deleting a document removes it from future retrieval. Existing transcripts retain their citation snapshots.

## Deploy a personal demo

Use Vercel Hobby for this personal portfolio deployment. Import the repository and set `DATABASE_URL` from the dedicated Supabase Free project, `AI_MODE=demo`, and `PUBLIC_DEMO=true` in the deployment environment. The Marketplace integration can populate `POSTGRES_URL` if you prefer managed provisioning. Open the deployment and repeat the demo walkthrough. Supabase Free may pause inactive projects. [Vercel Hobby plan](https://vercel.com/docs/plans/hobby) · [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) · [Supabase Marketplace integration](https://vercel.com/marketplace/supabase)

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Vitest covers ingestion, citation validation, workspace isolation, turn reservation, and concurrent rate limiting. Playwright exercises the production build with the three upload formats, streaming, citations, reloading, handoff, operator replies, settings, metrics, mobile layout, and an automated accessibility scan. The CI workflow also runs storage tests against a native PostgreSQL + pgvector service.

Run `python scripts/evaluate.py --output .data/evaluation.json` against a running local demo. The runner imports fictional policies into a fresh session, checks retrieved sources and citation provenance, compares expected facts, and exercises follow-up context, a knowledge gap, and embedded instructions. In one local run all six cases passed, elapsed times ranged from 252 to 550 ms, and support metrics stayed unchanged. This small fixture evaluates the extractive baseline. The separate live smoke tested Gemini 3.1 Flash-Lite with Gemini Embedding 2 through retrieval, citation, follow-up, and handoff. Gemini 3.5 Flash-Lite passed a connection check.

See the [HTTP API reference](docs/api.md) for endpoints, error codes, and the streaming contract.

## Scope and limitations

- An anonymous workspace is tied to one browser cookie. The operator and visitor are two roles exercised from the same inbox. Shared team accounts, role-based authorization, external chat channels, agent assignment, and notifications are outside this MVP.
- PDFs need selectable text. Rich layout, scanned pages, files beyond the ingestion limits, and background import jobs are outside the current extractor.
- The demo uses lexical features and extractive replies. Semantic retrieval and multilingual generation are available in local Gemini modes. The small evaluation fixture does not establish factual accuracy on new data.
- Production adoption would need enforceable retention and deletion by customer, audit events, verified isolation for authenticated organizations, provider observability, and a human escalation channel.
