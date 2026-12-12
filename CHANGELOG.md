# Changelog

## Unreleased · v1.1 Public Beta

- Adds opt-in HTTPS authentication for a single canonical Vercel origin while preserving the anonymous extractive demo.
- Adds a database-backed enrollment pause and concurrent account cap, plus configurable email budgets for the pilot.
- Clarifies workspace-owned Gemini usage, data handling, quotas and billing in the onboarding flow.
- Documents SMTP options, the isolated two-account verification procedure and release criteria. [Public Beta runbook](docs/public-beta.md)

## [v1.0.0](https://github.com/oliverzxr/context-ai/releases/tag/v1.0.0) · 2026-11-30

A demonstração pública usa dados fictícios e respostas extrativas. Contas, BYOK e o widget generativo foram homologados privadamente. O manifesto e o lockfile receberam o número `1.0.0` na revisão documental posterior ao lançamento. O snapshot da tag conserva `0.1.0`.

- Entrada bilíngue com caminho direto para a demonstração.
- Supabase Auth com verificação de e-mail, recuperação, sessão, exclusão e workspace privado.
- Recuperação em duas etapas, com nova tentativa de senha após verificar o código, contagem regressiva de reenvio e alteração de senha autenticada.
- Perfil e segurança dentro de Configurações, progresso persistido do onboarding e prévia de boas-vindas do agente.
- BYOK Gemini por workspace, dica mascarada e guia integrado.
- Arquivamento e restauração de conversas resolvidas com histórico preservado.
- Insights no fuso do navegador, importação mais compacta e sugestões no Playground.
- CI com verificação de banco nativo e suítes de navegador para demonstração e contas.
- BYOK e prévia autenticada do widget habilitáveis separadamente em homologação. O build de staging recusa código desatualizado.
- Um limite de operação de IA simultânea por workspace, abas acessíveis do agente e identificação persistida de respostas humanas.
- Sincronização condicional do Inbox e do widget, envio idempotente, encerramento sincronizado e citações visíveis apenas no ambiente operacional.
- Indicação interna de política acionada, preservação de fontes ao longo da conversa e contingência para pagamento parcialmente documentado.

## 0.1.0

- Inbox, documentos PDF/TXT/Markdown, RAG com citações, encaminhamento humano e Insights.
- Demonstração anônima fictícia, modos Gemini locais e avaliação reproduzível em Python.
