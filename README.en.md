<p align="center"><img src="docs/readme/brand.svg" width="52" height="52" alt=""></p>
<h1 align="center">ContextAI</h1>
<p align="center"><strong>A support inbox with answers grounded in your documents<br>and a built-in handoff to human operators.</strong></p>
<p align="center">
  <a href="https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/oliverzxr/context-ai/ci.yml?branch=main&amp;label=CI&amp;style=flat&amp;color=4b5563" alt="CI for the main branch"></a>
  <a href="https://github.com/oliverzxr/context-ai/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/release-v1.0.0-4b5563?style=flat" alt="Release v1.0.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4b5563?style=flat" alt="MIT license"></a>
</p>
<p align="center"><a href="https://context-ai-flax.vercel.app/demo"><strong>Open the live demo</strong></a><br><sub>Fictional data, no sign-up · <a href="README.md" lang="pt-BR">Português</a></sub></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/inbox-en-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/inbox-en-light.png">
  <img src="docs/readme/inbox-en-light.png" alt="ContextAI Inbox with the queue on the left, an English conversation about returns and shipping in the middle, and the cited returns policy on the right" width="100%">
</picture>
<p align="center"><sub>The live demo Inbox with a cited passage open beside the conversation.</sub></p>

## Overview

ContextAI brings the knowledge base, agent replies, and human queue into one workspace. Each citation opens the passage used in the reply. When an operator takes over, they can see the conversation history and the evidence the agent had available.

1. Open **Avery Morgan’s** conversation and select the returns policy citation.
2. In a new conversation, ask *“How long does standard shipping take?”* and open the citation. Then ask *“What is the capital of Iceland?”* to trigger the default handoff when evidence is missing.
3. Take the conversation, reply as an operator, and mark it resolved.

### Features

| Area | What you can try in the demo |
| --- | --- |
| **Inbox** | Search, filter, take over, resolve, archive and restore conversations while preserving the history. |
| **Data** | Import and index text-based PDFs, TXT, and Markdown. |
| **Playground** | Test questions, inspect citations and simulate handoffs apart from the queue and operational metrics. |
| **Insights** | Track conversation volume, support states and citation coverage. |

## From retrieval to human handoff

1. **Indexing.** The server extracts text, splits documents into passages and stores vectors with source metadata. PDFs retain page information.
2. **Retrieval.** pgvector ranks passages by cosine distance within the workspace and embedding model. The demo computes term-based vectors locally. Gemini mode uses semantic embeddings and structured generation.
3. **Response.** The demo selects excerpts from its sources. In Gemini mode, the server checks references and retrieved excerpts before saving the message and its citations. Partially grounded replies can retain their sources during handoff.
4. **Continuity.** When evidence is missing, the policy can transfer the conversation, offer human support or show a fallback message. Generation pauses while an operator handles the conversation. The operator can resolve it or return it to the agent.

## Architecture

```mermaid
flowchart TB
    UI["Inbox · Data · Playground · Insights"] --> API["Next.js API · validation and session"]
    Auth["Supabase Auth · private staging"] --> API
    API --> RAG["Ingestion, retrieval and response"]
    API --> Support["Conversations, events and human queue"]
    RAG --> DB[("PostgreSQL + pgvector")]
    Support --> DB
    RAG --> Gemini["Gemini · opt-in mode"]
```

Route Handlers enforce input validation, authorization and quotas. The storage layer shares queries and transactions across native PostgreSQL and PGlite. The HTTP contract includes the NDJSON events used to stream replies. [API reference](docs/api.md)

## Stack

| Layer | Technologies |
| --- | --- |
| **Application** | Next.js App Router, React, TypeScript, Tailwind CSS, Lucide and Zod |
| **Storage and identity** | PostgreSQL, pgvector, PGlite for local execution and Supabase Auth in staging |
| **Knowledge and AI** | pdf-parse, vector retrieval, Vercel AI SDK and Gemini in opt-in mode |
| **Verification** | Vitest, Playwright, axe, Python and GitHub Actions |

## Engineering and security

- **Workspace scope.** The demo uses an anonymous session. In staging, the verified identity determines the workspace on the server, and private queries use a restricted role with row-level security (RLS) policies.
- **Credentials and quotas.** User-supplied Gemini API keys (BYOK) are encrypted with AES-256-GCM and bound to the workspace. The API enforces request, document size and AI concurrency limits.
- **Conversation consistency.** Message submission uses per-conversation idempotency identifiers. The Inbox and widget check history versions to reduce repeated transfers. The widget preview restricts embedding origins and keeps evidence within the authorized operator interface.

[Technical decisions in Portuguese](docs/entrevista.md) · [Performance and synchronization in Portuguese](docs/desempenho.md)

## Tests and results

CI for the `v1.0.0` tag passed lint, typechecking, Vitest, native PostgreSQL 17 and pgvector storage tests, the build, demo Playwright tests, and account Playwright tests with simulated Supabase Auth. Staging with real Supabase and Gemini uses separate scenarios and fictional data. [CI run](https://github.com/oliverzxr/context-ai/actions/runs/46360649228) · [Release evidence in Portuguese](docs/release-v1.md)

<details>
<summary>Run the local test suite</summary>

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:auth
```

With the local demo running, the Python evaluator checks retrieval, citations, continuity and fallback behavior on a synthetic corpus.

```sh
python scripts/evaluate.py --base-url http://localhost:3000 --output .data/evaluation.json
```

</details>

## Local setup

Use **Node.js 24** and run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [localhost:3000/demo](http://localhost:3000/demo). The default configuration uses PGlite in `.data/contextai` and starts without an API key or an external database. To use PostgreSQL with pgvector, run `docker compose up -d` and set `DATABASE_URL` in `.env.local`. [Example environment variables](.env.example)

## Environments, limits and roadmap

| Environment | Scope |
| --- | --- |
| **Live demo** | Vercel and Supabase. Fictional workspace, extractive replies and anonymous access. |
| **Local demo** | The same extractive mode, with the option to try the widget on a fictional local site. |
| **Private staging** | Supabase Auth accounts, Gemini BYOK generation and embeddings, and a localhost widget preview requiring the owner’s session. [Setup in Portuguese](docs/account-setup.md) |
| **Planned** | Public sign-up, public BYOK and an external generative channel depend on HTTPS validation, isolation, privacy and abuse controls. [Roadmap](docs/roadmap.md#english-summary) |

Scanned PDFs require OCR before import. Demo retrieval depends on terms shared with the knowledge base, and embedded instruction filters provide partial coverage. Citations expose where the text came from. Each claim's accuracy requires its own evaluation.

## Documentation and license

- [v1.0.0 release notes](https://github.com/oliverzxr/context-ai/releases/tag/v1.0.0) and [changelog](CHANGELOG.md)
- [Demo walkthrough and code tour in Portuguese](docs/entrevista.md)
- [MIT license](LICENSE)
