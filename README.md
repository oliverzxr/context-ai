# ContextAI

[English](README.en.md) · [Demonstração pública](https://context-ai-flax.vercel.app) · [Candidata v1.0.0](docs/release-v1.md)

[![CI na main](https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/oliverzxr/context-ai/actions/workflows/ci.yml)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-2563eb)](LICENSE)

Inbox de atendimento com fontes consultáveis. O agente recupera passagens da base de conhecimento, cita as que usou e encaminha o atendimento quando falta evidência. Uma pessoa pode assumir a conversa, responder pelo próprio Inbox e devolver o atendimento ao agente.

A demonstração publicada roda em Vercel Hobby e Supabase Free com dados fictícios e respostas extrativas. As capturas mostram a candidata local.

![Inbox do ContextAI com uma passagem de referência aberta](docs/screenshots/inbox.png)

[Entrada](docs/screenshots/entry.png) · [Onboarding](docs/screenshots/private-onboarding.png) · [Dados](docs/screenshots/data.png) · [Insights](docs/screenshots/insights.png) · [Evidências no celular](docs/screenshots/mobile-evidence.png)

## Experimente

1. Abra uma conversa fictícia e selecione uma citação para ler a passagem original.
2. Inicie uma conversa e pergunte “Qual é o prazo da entrega padrão?”. Pergunte depois “Qual é a capital da Islândia?” para ver um encaminhamento por falta de evidência.
3. Assuma o atendimento, responda como atendente e resolva a conversa. Arquive e restaure para conferir o histórico e a busca.
4. Importe um PDF com texto, TXT ou Markdown em **Dados**. Use o **Playground** para testar sem alterar a fila ou os indicadores.
5. Na demonstração local, abra **Integrações**, ative o canal web e salve a origem preenchida. Abra o site fictício, inicie o chat e peça um atendente. A conversa aparece no Inbox e a resposta do operador volta ao widget. [Captura do widget](docs/screenshots/widget.png)

## Execute localmente

Requer Node.js 24. O modo demonstrativo inicia sem credenciais ou serviços externos.

```sh
npm ci
npm run dev
```

Abra [localhost:3000](http://localhost:3000) para ver a entrada ou [localhost:3000/demo](http://localhost:3000/demo) para abrir diretamente o Inbox fictício. O PostgreSQL embutido via PGlite persiste em `.data/contextai`. Para PostgreSQL nativo com pgvector, rode `docker compose up -d` e configure `DATABASE_URL` conforme [o arquivo de exemplo](.env.example).

| Variáveis | Uso |
| --- | --- |
| `AI_MODE`, `DATA_DIRECTORY`, `DATABASE_URL`, `PUBLIC_DEMO` | Separam demonstração, persistência do banco e modos locais. |
| `CONTEXTAI_AUTH_ENABLED`, `CONTEXTAI_AUTH_ORIGIN`, `SUPABASE_URL` | Habilitam contas e definem a origem canônica. |
| `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Chaves do Supabase Auth. A secret key é usada no servidor para exclusão de conta. |
| `CONTEXTAI_ACCOUNT_BYOK`, `CONTEXTAI_KEY_ENCRYPTION_KEY` | Ativam o BYOK por conta. A chave de criptografia é independente, com 32 bytes aleatórios em base64url. |
| `CONTEXTAI_LOCAL_ACCESS_TOKEN`, `GOOGLE_GENERATIVE_AI_API_KEY` | Opções para os modos Gemini locais. A chave em variável de ambiente fica restrita ao modo legado de teste controlado. |

Use o `.env.local` ignorado pelo Git. O [guia de configuração](docs/account-setup.md) cobre Supabase, templates de e-mail e homologação do BYOK. Os modelos de geração e de embeddings podem ser configurados separadamente. O Gemini Free tem cotas e condições por projeto. [Documentação da chave Gemini](https://ai.google.dev/gemini-api/docs/api-key) · [Preços e plano gratuito](https://ai.google.dev/gemini-api/docs/pricing)

## Arquitetura

```mermaid
flowchart LR
    Demo["Demonstração anônima"] --> API["API Next.js"]
    Conta["Conta verificada"] --> Auth["Supabase Auth"]
    Auth --> API
    API --> Escopo["Sessão e escopo do workspace"]
    Escopo --> Banco["PostgreSQL + pgvector"]
    Widget["Widget em iframe"] --> Visitante["Sessão do visitante e limites"]
    Visitante --> API
    API --> Politica["Intenção, idioma e contingência"]
    Politica --> RAG["Extração, embeddings e recuperação"]
    RAG --> Banco
    RAG --> Agente["Respostas extrativas ou Gemini BYOK"]
    Agente --> Citacao["Resposta e citações"]
    Citacao --> Inbox["Inbox ou Playground isolado"]
    Inbox --> Humano["Fila humana e histórico"]
```

- A API verifica a sessão do Supabase no servidor. O workspace privado vem da conta autenticada. As consultas privadas usam um papel sem bypass de RLS e escopo por transação. A demonstração usa sessão anônima e dados separados.
- PDF, TXT e Markdown são extraídos e divididos em passagens. O pgvector recupera as mais próximas dentro do workspace e do modelo de embeddings. Uma troca de modelo de embeddings exige reindexação.
- As respostas em streaming citam passagens numeradas. A aplicação valida os identificadores das citações e guarda trechos junto ao histórico. A cobertura de citações indica presença de evidência referenciada e não estima precisão factual.
- Encaminhamento, atendimento humano, resolução e arquivamento registram eventos. O arquivamento preserva mensagens e métricas. Os gráficos agregam no fuso do navegador.
- Cumprimentos, identidade e pedidos explícitos de atendimento usam a política local. Se faltar evidência para uma pergunta factual, o modo configurado encaminha, oferece atendimento ou envia uma mensagem. Uma oferta só muda a fila após a aceitação.
- O widget compartilha o histórico com o Inbox. As origens autorizadas limitam a incorporação com CSP. O token da sessão autoriza a leitura e escrita de uma conversa. O widget usa respostas extrativas e fontes fictícias. Em hospedagem de demonstração, fica desativado por padrão via `CONTEXTAI_WEB_DEMO_ENABLED`.
- A credencial BYOK é criptografada com AES-256-GCM e vinculada ao workspace. O navegador recebe estado e um identificador mascarado. A credencial do workspace alimenta geração e embeddings. Limites de consumo, upload e concorrência por conversa são aplicados no servidor.

[Contrato da API](docs/api.md) · [Changelog](CHANGELOG.md) · [Licença MIT](LICENSE)

## Avaliação e testes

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

O executor Python usa um corpus fictício para avaliar recuperação, citações, continuidade, cumprimentos, manipulação e contingência. Os 12 casos passaram localmente, com indicadores operacionais inalterados. A suíte de contas executa o SDK Supabase contra um serviço simulado local. O CI inclui testes de armazenamento com PostgreSQL e pgvector nativos.

Os testes opt-in com Gemini usam a chave de um projeto gratuito em `.env.local`. Rode `npm run test:gemini -- --byok` para o fluxo de RAG e encaminhamento. Para testar BYOK na rota privada, defina `CONTEXT_TEST_LIVE_GEMINI=true` no processo e rode `npm run test:auth:gemini`. Use apenas documentos fictícios.

## Limites da candidata

A demonstração usa recuperação lexical e respostas extrativas. Os fluxos de conta foram testados localmente com Supabase simulado. Entrega real de e-mail, configuração HTTPS e execução do CI nativo precisam ser verificadas na homologação. O BYOK público fica desativado por padrão. O suporte a arquivos PDF exige texto selecionável. O filtro de instruções embutidas oferece proteção parcial. [Critérios para publicar a v1.0.0](docs/release-v1.md)
