<p align="center"><img src="docs/readme/brand.svg" width="52" height="52" alt=""></p>
<h1 align="center">ContextAI</h1>
<p align="center"><strong>Inbox de suporte com respostas fundamentadas em documentos<br>e encaminhamento para atendimento humano.</strong></p>
<p align="center">
  <a href="https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/oliverzxr/context-ai/ci.yml?branch=main&amp;label=CI&amp;style=flat&amp;color=4b5563" alt="CI da branch main"></a>
  <a href="https://github.com/oliverzxr/context-ai/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/release-v1.0.0-4b5563?style=flat" alt="Release v1.0.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4b5563?style=flat" alt="Licença MIT"></a>
</p>
<p align="center"><a href="https://context-ai-flax.vercel.app/demo"><strong>Abrir demonstração pública</strong></a><br><sub>Dados fictícios, sem cadastro · <a href="README.en.md" lang="en">English</a></sub></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/inbox-pt-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/inbox-pt-light.png">
  <img src="docs/readme/inbox-pt-light.png" alt="Inbox do ContextAI com a fila à esquerda, a conversa de Avery Morgan no centro e o trecho da política de devoluções à direita" width="100%">
</picture>
<p align="center"><sub>Inbox da demonstração pública com a passagem citada aberta ao lado da conversa.</sub></p>

## Visão geral

O ContextAI reúne a base de conhecimento, as respostas do agente e a fila humana em um único workspace. Cada citação abre a passagem usada na resposta. Ao assumir uma conversa, o operador recebe o histórico e as evidências que já estavam disponíveis ao agente.

1. Abra a conversa de **Avery Morgan** e selecione a fonte da política de devoluções.
2. Em uma nova conversa, pergunte *“Qual é o prazo da entrega padrão?”* e abra a citação. Depois pergunte *“Qual é a capital da Islândia?”* para acionar o encaminhamento padrão por falta de evidência.
3. Assuma o atendimento, responda como operador e resolva a conversa.

### Funcionalidades

| Área | O que você pode experimentar na demo |
| --- | --- |
| **Inbox** | Buscar, filtrar, assumir, resolver, arquivar e restaurar conversas com o histórico preservado. |
| **Dados** | Importar e indexar PDF com texto selecionável, TXT e Markdown. |
| **Playground** | Testar perguntas, inspecionar citações e simular encaminhamentos em um espaço separado da fila e dos indicadores. |
| **Insights** | Acompanhar volume, estados dos atendimentos e cobertura de citações. |

## Da recuperação ao atendimento humano

1. **Indexação.** O servidor extrai o texto, divide os documentos em passagens e armazena os vetores junto aos metadados da fonte. PDFs preservam a informação de página.
2. **Recuperação.** O pgvector ordena passagens por distância cosseno dentro do workspace e do modelo de embeddings. A demo usa vetores de termos calculados localmente. O modo Gemini usa embeddings semânticos e geração estruturada.
3. **Resposta.** A demo seleciona trechos das fontes. No modo Gemini, o servidor verifica referências e trechos recuperados antes de persistir a mensagem e suas citações. Respostas parcialmente fundamentadas podem manter as fontes durante o encaminhamento.
4. **Continuidade.** Quando falta evidência, a política pode encaminhar, oferecer atendimento ou mostrar uma mensagem de contingência. Enquanto um operador atende, a geração fica pausada. O operador pode resolver a conversa ou devolvê-la ao agente.

## Arquitetura

```mermaid
flowchart TB
    UI["Inbox · Dados · Playground · Insights"] --> API["API Next.js · validação e sessão"]
    Auth["Supabase Auth · homologação privada"] --> API
    API --> RAG["Ingestão, recuperação e resposta"]
    API --> Support["Conversas, eventos e fila humana"]
    RAG --> DB[("PostgreSQL + pgvector")]
    Support --> DB
    RAG --> Gemini["Gemini · modo opt-in"]
```

Os Route Handlers concentram validação, autorização e cotas. A camada de armazenamento compartilha consultas e transações entre PostgreSQL nativo e PGlite. O contrato HTTP inclui os eventos NDJSON usados no fluxo de resposta. [Referência da API](docs/api.md)

## Stack

| Camada | Tecnologias |
| --- | --- |
| **Aplicação** | Next.js App Router, React, TypeScript, Tailwind CSS, Lucide e Zod |
| **Persistência e identidade** | PostgreSQL, pgvector, PGlite para execução local e Supabase Auth em homologação |
| **Conhecimento e IA** | pdf-parse, recuperação vetorial, Vercel AI SDK e Gemini no modo opt-in |
| **Validação** | Vitest, Playwright, axe, Python e GitHub Actions |

## Engenharia e segurança

- **Escopo de workspace.** A demonstração usa uma sessão anônima. Na homologação, a identidade verificada determina o workspace no servidor e as consultas privadas usam um papel restrito com políticas de segurança por linha (RLS).
- **Credenciais e cotas.** A chave Gemini fornecida pelo usuário (BYOK) fica criptografada com AES-256-GCM e vinculada ao workspace. A API aplica limites de requisição, tamanho de documento e concorrência de IA.
- **Consistência do atendimento.** O envio usa identificadores idempotentes por conversa. O Inbox e o widget consultam versões do histórico para reduzir transferências repetidas. A prévia do widget limita a origem e mantém as evidências na interface autorizada do operador.

[Decisões técnicas](docs/entrevista.md) · [Desempenho e sincronização](docs/desempenho.md)

## Testes e resultados

O CI da tag `v1.0.0` passou em lint, typecheck, Vitest, testes de armazenamento com PostgreSQL 17 e pgvector nativos, build, Playwright da demo e Playwright de contas com Supabase Auth simulado. A homologação com Supabase e Gemini reais usa cenários separados e dados fictícios. [Execução do CI](https://github.com/oliverzxr/context-ai/actions/runs/46360649228) · [Evidências da release](docs/release-v1.md)

<details>
<summary>Reproduzir a suíte local</summary>

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:auth
```

Com a demo local em execução, o avaliador Python verifica recuperação, citações, continuidade e contingência em um corpus sintético.

```sh
python scripts/evaluate.py --base-url http://localhost:3000 --output .data/evaluation.json
```

</details>

## Instalação local

Use **Node.js 24** e execute os comandos na raiz do repositório.

```sh
npm ci
npm run dev
```

Abra [localhost:3000/demo](http://localhost:3000/demo). A configuração padrão usa PGlite em `.data/contextai` e inicia sem chave de API ou banco externo. Para usar PostgreSQL com pgvector, rode `docker compose up -d` e configure `DATABASE_URL` em `.env.local`. [Variáveis de exemplo](.env.example)

## Ambientes, limites e roadmap

| Ambiente | Escopo |
| --- | --- |
| **Demonstração pública** | Vercel e Supabase. Workspace fictício, respostas extrativas e acesso anônimo. |
| **Demo local** | Mesmo modo extrativo, com opção de testar o widget em um site fictício local. |
| **Homologação privada** | Contas com Supabase Auth, geração e embeddings com Gemini BYOK e prévia do widget em localhost com sessão do proprietário. [Configuração](docs/account-setup.md) |
| **Planejado** | Cadastro, BYOK e canal externo generativo públicos dependem de validação em HTTPS, isolamento, privacidade e controles de abuso. [Roadmap](docs/roadmap.md) |

PDFs digitalizados exigem OCR prévio. A recuperação da demo depende de termos em comum com a base, e os filtros de instruções embutidas têm cobertura parcial. As citações permitem inspecionar a origem do texto. A precisão de cada afirmação exige avaliação própria.

## Documentação e licença

- [Notas da v1.0.0](https://github.com/oliverzxr/context-ai/releases/tag/v1.0.0) e [changelog](CHANGELOG.md)
- [Roteiro de demonstração e percurso pelo código](docs/entrevista.md)
- [Licença MIT](LICENSE)
