# Proposta de release v1.0.0

**Título sugerido** · ContextAI v1.0.0 — Atendimento assistido com evidências

**Descrição** · Um inbox de suporte que cita passagens da base de conhecimento, encaminha perguntas para atendimento humano, registra transições e separa experimentos dos indicadores operacionais.

O link para recrutadores é a demonstração fictícia. A candidata acrescenta contas privadas, autenticação Supabase e Gemini BYOK controlado por configuração. A entrega de e-mail e a ativação pública das contas dependem de validação em homologação.

## Metadados GitHub propostos

| Campo | Valor |
| --- | --- |
| Descrição | Evidence-first support inbox with document RAG, Gemini BYOK, human handoff, and isolated evaluations. |
| Website | [context-ai-flax.vercel.app](https://context-ai-flax.vercel.app) |
| Tópicos | `nextjs` · `typescript` · `react` · `python` · `rag` · `gemini-api` · `artificial-intelligence` · `conversational-ai` · `postgresql` · `pgvector` · `supabase` · `customer-support` · `playwright` |

## Critérios de publicação

- [ ] Aprovar a candidata e decidir se a v1 abre somente a demonstração ou também as contas privadas.
- [ ] Executar o GitHub Actions no commit candidato com PostgreSQL nativo e pgvector.
- [ ] Em projeto separado, confirmar migração e papel RLS no Supabase. Testar isolamento entre duas contas em HTTPS, inclusive documentos, embeddings, conversas, configurações e credenciais.
- [ ] Confirmar e-mail de cadastro e recuperação com SMTP autorizado no plano gratuito. Testar expiração e repetição de código, logout, sessão expirada e exclusão. Esta etapa é necessária para publicar contas.
- [ ] Para habilitar o BYOK público, repetir conexão, troca e remoção com chaves de teste de dois workspaces. Manter a flag desligada enquanto a validação da infraestrutura estiver pendente.
- [ ] Para publicar o widget fictício, validar a política de incorporação, a revogação de sessões e as cotas em HTTPS. Adotar limites e controles de abuso verificados antes de qualquer canal externo com Gemini.
- [ ] Conferir a demonstração e os links do README. Atualizar metadados do repositório, versão do pacote, tag e release após aprovação.

## Rodada de validação local

Lint, typecheck e build de produção passaram. O Vitest aprovou 25 testes. O Playwright aprovou 25 testes da demonstração, incluindo o widget em uma segunda origem, e quatro testes de autenticação com um servidor de Auth simulado. O teste Gemini ao vivo ficou fora desta rodada.

A avaliação Python passou nos 12 casos com dados fictícios, mantendo os indicadores operacionais iguais. No Supabase de homologação, PostgreSQL 17, pgvector e RLS foram verificados após as migrações. A consulta de configuração do Auth retornou e-mail habilitado e confirmação automática desabilitada. O teste de recuperação com envio real de OTP após a correção e a rodada de GitHub Actions no novo checkpoint ainda estão pendentes.

## Limites e operação

A demonstração é anônima, fictícia e usa respostas extrativas. O produto privado oferece um workspace por conta. Times, OAuth do Google, automações externas e faturamento estão fora da candidata. O banco aplica RLS ao papel de acesso privado, além da associação servidor–conta. A aplicação conserva um papel privilegiado para migração, provisionamento e exclusão, portanto o acesso às credenciais de infraestrutura continua sensível.

A exclusão remove os dados ativos em cascata e solicita a remoção da conta pelo Supabase. Backups seguem a retenção do serviço. Uma falha remota pode exigir nova tentativa em **Configurações → Minha conta**, com o workspace já indisponível. Após alterar a senha, o aplicativo encerra a sessão local e solicita revogação global; tokens de acesso já emitidos podem continuar válidos até expirarem conforme a configuração do Supabase. As heurísticas de ingestão dão proteção parcial contra instruções embutidas. Cobertura e validade de citações não medem precisão factual.

As mutações do navegador verificam a origem. O servidor valida entradas e limita uploads a 2 MB, 25 páginas e 48 passagens. Consultas usam parâmetros, e textos de usuários e fontes são renderizados como texto. As rotas de autenticação têm limites por destinatário e por instância. As cotas de Gemini são por workspace privado, e uma conversa só pode ter uma resposta em andamento. O cadastro aberto ainda exige validação de abuso e do fluxo de sessão contra a infraestrutura real.

O canal web fictício foi validado no Chromium em duas origens locais. O identificador público seleciona o canal. Uma sessão expira em 24 horas e seu token autoriza apenas um histórico. O servidor aplica cotas por token, canal e instância. A origem limita onde o iframe pode ser montado. O canal web não consulta credenciais nem documentos privados.

O agente separa regras de sistema, orientação de estilo, mensagens e passagens. Instruções embutidas reconhecidas são removidas na importação e na recuperação. Diretivas conhecidas recebem uma resposta local. As verificações de citações cobrem a integridade das referências. A cobertura de ataques e a correção factual exigem avaliações adicionais.
