# ContextAI

ContextAI is an evidence-first support inbox. It answers questions from a company’s knowledge base, shows which passages support each reply, and sends questions it cannot answer to a human queue.

[Open the live demo](https://context-ai-flax.vercel.app)

![ContextAI inbox with a conversation and its cited evidence](docs/screenshots/inbox.png)

## Try the demo

The [hosted demo](https://context-ai-flax.vercel.app) runs on Vercel Hobby and Supabase Free. It uses fictional data and extractive replies.

Install [Node.js 24](https://nodejs.org/) and run the following commands from the repository root.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The demo starts without an API key, Docker, or a database service. PostgreSQL runs inside the Node.js process through PGlite and stores data in `.data/contextai`. Each browser session gets its own workspace. Fieldwork Supply, its customers, and its policies are fictional examples.

1. Open Avery’s conversation and select the numbered citation to inspect the passage.
2. Start a new conversation and ask “How long does standard shipping take?” to see a streamed, cited reply.
3. Ask “What is the capital of Iceland?” in an open thread. The agent records a knowledge gap and moves the thread to **Needs human**.
4. Reply as an operator, mark the thread resolved, and check **Insights** for the updated counts.
5. Import a text document in **Knowledge**, then start a conversation about a detail unique to that document.

[Mobile inbox screenshot](docs/screenshots/mobile-inbox.png)

![Support activity calculated from the demo workspace after an operator resolves a thread](docs/screenshots/insights.png)

## Architecture

```mermaid
flowchart LR
    Browser["Inbox, knowledge, insights, settings"] --> API["Next.js route handlers"]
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
| Retrieval | Exact cosine top-k is scoped by workspace and embedding model. This keeps the bounded demo corpus simple. Changing the embedding model requires re-importing documents. |
| Chat | Streams provisional deltas as newline-delimited JSON. The final event contains the committed thread and clickable citation snapshots. A short database lease serializes competing turns. |
| Handoff | A thread can be open, waiting for a human, or resolved. Waiting threads accept messages from the visitor and a human operator, while agent generation pauses. |
| Analytics | SQL counts current conversation states, grounded and insufficient agent replies, and message activity on seven UTC days. The grounding rate divides cited replies by completed agent replies, including refusals for insufficient evidence. |

The UI uses Next.js 16.4, React 19.3, and Inter. Component styles use CSS tokens for the Dark, Light, and System themes. The inbox keeps the source excerpt beside the reply on desktop and gives evidence its own view on mobile. The lockfile pins the installed versions. TypeScript 6.0.3 keeps the Next.js lint integration compatible with typescript-eslint. [Next.js installation and compatibility](https://nextjs.org/docs/app/getting-started/installation) · [TypeScript 7 migration notes](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)

`npm run build` uses Turbopack's native CSS support and imports Tailwind's static Preflight stylesheet. The previous PostCSS worker exited before connecting to Turbopack in local Windows builds. The component styles only needed the reset and a visually hidden utility, so the build no longer starts that worker. [Turbopack CSS support](https://nextjs.org/docs/app/api-reference/turbopack) · [Tailwind Preflight](https://tailwindcss.com/docs/preflight)

## PostgreSQL and Supabase

Run `docker compose up -d` for local PostgreSQL 17 with pgvector. Copy `.env.example` to `.env.local`, set the example local `DATABASE_URL`, and restart Next.js. The application initializes the private `contextai` schema and pgvector extension on first use. Use a fresh project or a database where `vector` is already installed in the `extensions` schema.

For serverless hosting, use a dedicated **Supabase Free** project and its Supavisor transaction pooler on port 6543. ContextAI verifies the server hostname and certificate chain using the published Supabase root CA, and uses unnamed queries with bound parameters. Connect with a database role that can initialize the schema. The same query and transaction interfaces run against PGlite and native PostgreSQL. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Supabase TLS verification](https://supabase.com/docs/guides/platform/ssl-enforcement) · [Supabase Free limits](https://supabase.com/pricing) · [PGlite extensions](https://pglite.dev/extensions/)

## AI modes

| `AI_MODE` | Embeddings | Answers | Intended use |
| --- | --- | --- | --- |
| `demo` | Local hashed keywords with a small synonym map | Quotes matching sentences | Zero-credential portfolio walkthrough |
| `gemini` | Gemini Embedding 2, 768 dimensions | Gemini 3.1 Flash-Lite via Vercel AI SDK | Provider-backed RAG with one API key |
| `gateway` | Same Google embeddings as Gemini mode | Gemini 3.1 Flash-Lite via Vercel AI Gateway | Optional centralized generation usage and provider routing |

To run generative RAG, use a separate database or data directory, set `AI_MODE=gemini` and `GOOGLE_GENERATIVE_AI_API_KEY` in `.env.local`, then import a document into the new workspace. Gateway mode adds `AI_GATEWAY_API_KEY` locally or Vercel OIDC on a configured deployment. Embeddings still use Gemini directly so switching generation routes preserves the retrieval space. Reply instructions affect generative modes. The demo uses extractive replies and honors the configured agent name and automatic handoff setting in the transcript and queue.

Google documents free text usage for these models, subject to project quotas, eligible regions, and data-use terms. Use synthetic documents on the free tier. Vercel documents a USD 5 monthly Gateway credit on eligible free accounts and may require account verification. Direct Gemini is the default recommendation for provider-backed local testing. The public hosting configuration uses demo mode to avoid provider spend. [AI SDK Google provider](https://ai-sdk.dev/providers/ai-sdk-providers/google) · [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Gemini rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) · [AI Gateway pricing](https://vercel.com/docs/ai-gateway/pricing)

### Verify Gemini on the free tier

Create an API key in [Google AI Studio](https://aistudio.google.com/apikey) under a **Free** project with billing disabled. Save it as `GOOGLE_GENERATIVE_AI_API_KEY` in the Git-ignored `.env.local` file. Keep the key server-side. Then run `npm run build` and `npm run test:gemini`. The opt-in smoke test starts the production build with a temporary in-memory workspace, indexes two fictional policies, and checks a streamed citation, a contextual follow-up, and a persisted human handoff for a missing policy. It makes live Google requests and runs only when explicitly invoked. [Gemini API key setup](https://ai.google.dev/gemini-api/docs/api-key)

## Security and operating limits

- Workspace sessions use randomly generated opaque cookies. Only their hashes are stored. Workspace scope is included in reads and writes and enforced in parent-child foreign keys. The application uses server-side database access. RLS is enabled without public policies.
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

See the [HTTP API reference](docs/api.md) for endpoints, error codes, and the streaming contract.

## Scope and limitations

- An anonymous workspace is tied to one browser cookie. The operator and visitor are two roles exercised from the same inbox. Shared team accounts, role-based authorization, external chat channels, agent assignment, and notifications are outside this MVP.
- PDFs need selectable text. Rich layout, scanned pages, files beyond the ingestion limits, and background import jobs are outside the current extractor.
- The demo uses lexical features and an extractive answer. Semantic paraphrases and multilingual generation require a real provider. Retrieval thresholds are initial heuristics and need a labeled evaluation set before production use.
- Production adoption would need enforceable retention and deletion by customer, audit events, verified isolation for authenticated organizations, provider observability, and a human escalation channel.
