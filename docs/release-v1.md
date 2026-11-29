# Proposta de release v1.0.0

**Título sugerido** · ContextAI v1.0.0 — Atendimento assistido com evidências

**Descrição** · Um inbox de suporte que cita passagens da base de conhecimento, encaminha perguntas para atendimento humano, registra transições e separa experimentos dos indicadores operacionais.

O link para recrutadores é a demonstração fictícia. A candidata acrescenta contas privadas com Supabase Auth, Gemini BYOK e uma prévia autenticada do widget em localhost. A versão pública proposta mantém cadastro, BYOK e canal generativo bloqueados.

## Metadados GitHub propostos

| Campo | Valor |
| --- | --- |
| Descrição | Evidence-first support inbox with document RAG, Gemini BYOK, human handoff, and isolated evaluations. |
| Website | [context-ai-flax.vercel.app](https://context-ai-flax.vercel.app) |
| Tópicos | `nextjs` · `typescript` · `react` · `python` · `rag` · `gemini-api` · `artificial-intelligence` · `conversational-ai` · `postgresql` · `pgvector` · `supabase` · `customer-support` · `playwright` |

O repositório público já aponta para o site de demonstração e ainda não tem tópicos. A branch pública padrão permanece `main`. [Repositório público](https://github.com/oliverzxr/context-ai)

## Critérios de publicação

- [ ] Aprovar a candidata e decidir se a v1 abre somente a demonstração ou também as contas privadas.
- [ ] Executar o GitHub Actions no commit candidato com PostgreSQL nativo e pgvector.
- [ ] Em projeto separado, confirmar migração e papel RLS no Supabase. Testar isolamento entre duas contas em HTTPS, inclusive documentos, embeddings, conversas, configurações e credenciais.
- [ ] Confirmar e-mail de cadastro e recuperação com SMTP autorizado no plano gratuito. Testar expiração e repetição de código, logout, sessão expirada e exclusão. Esta etapa é necessária para publicar contas.
- [ ] Para habilitar o BYOK público, repetir conexão, troca e remoção com chaves de teste de dois workspaces. Manter a flag desligada enquanto a validação da infraestrutura estiver pendente.
- [ ] Para publicar o widget fictício, validar a política de incorporação, a revogação de sessões e as cotas em HTTPS. Adotar limites e controles de abuso verificados antes de qualquer canal externo com Gemini.
- [ ] Conferir a demonstração e os links do README. Atualizar metadados do repositório, versão do pacote, tag e release após aprovação.

## Rodada de validação local

| Validação | Resultado |
| --- | --- |
| Homologação manual do mantenedor com Supabase real | Cadastro e confirmação por SMTP personalizado. OTP de recuperação verificado, senha anterior recusada sem perder a sessão, nova senha aceita, login anterior recusado e novo login aprovado. O workspace existente, o perfil, o onboarding e as configurações do agente persistiram. Temas claro e escuro verificados. |
| Vitest e Playwright | 26 testes Vitest, 25 testes de navegador da demonstração e cinco testes de conta com Auth simulado. Cobrem concorrência, sessões, exclusão, isolamento, acessibilidade, três formatos de arquivo e atendimento bidirecional. |
| Integração Gemini real | Um teste Playwright separado com Auth simulado e provedor real. Verificou Gemini 3.1 e 3.5 Flash-Lite, Embedding 2, importação sintética em três formatos, citações, continuidade, widget autenticado, mascaramento, remoção da chave e acesso cruzado bloqueado. Uma tentativa anterior atingiu o timeout de conexão e a repetição controlada passou. |
| PostgreSQL nativo | Migrações no PostgreSQL 17 de homologação com TLS e pgvector. Duas áreas fictícias foram criadas em uma transação revertida. O papel restrito acessou a área própria, não leu a outra área, conversas, credenciais ou canais e não alterou linhas da outra área. Confirmado RLS para documentos e sessões do widget. |
| Build e avaliação | Lint, typecheck, build de produção e build de homologação passaram. A avaliação Python passou nos 12 casos sintéticos e os indicadores operacionais permaneceram iguais. |

### Homologação manual restante

1. Na porta 3220, use duas contas reais de teste. Entre na primeira, conecte uma chave de um projeto gratuito com faturamento desligado e importe políticas fictícias em PDF, Markdown e TXT. No Playground, confirme a fonte de cada resposta, faça uma pergunta complementar e teste a contingência.
2. Em **Integrações**, habilite a prévia, copie o código e abra o site fictício. Peça atendimento humano, assuma no Inbox, confirme a pausa da IA, responda no Inbox, devolva ao agente e resolva. Confirme o bloqueio sem sessão e após desativar o canal.
3. Na segunda conta, confira que os documentos, as conversas e a credencial da primeira ficam inacessíveis. Em uma conta descartável, teste logout, expiração e exclusão, inclusive com uma sessão aberta em outro navegador.

### Integração e publicação

1. Após aprovação, envie a branch candidata e abra um PR para `main`. Aguarde o GitHub Actions com PostgreSQL 17 e pgvector. O workflow existente inicia um banco próprio e roda Vitest, Playwright e builds, sem apontar para os bancos reais. A rodada oficial no commit candidato ainda está pendente.
2. Revise a prévia Vercel em ambiente separado, com dados isolados, `PUBLIC_DEMO=true` e sem variáveis Gemini, Auth ou flags de prévia privada. Valide demonstração, importação permitida, RAG extrativo e saúde do banco. Se a prévia usar banco nativo, aponte para um banco destinado à prévia.
3. Após nova aprovação, integre a branch, publique a demonstração e valide o URL público. Se a verificação falhar, restaure a implantação anterior. Só então aplique descrição, website e topics propostos e publique a tag e a release v1.0.0.

## Limites e operação

A demonstração é anônima, fictícia e usa respostas extrativas. O produto privado oferece um workspace por conta. Times, OAuth do Google, automações externas e faturamento estão fora da candidata. O banco aplica RLS ao papel de acesso privado, além da associação servidor–conta. A aplicação conserva um papel privilegiado para migração, provisionamento e exclusão, portanto o acesso às credenciais de infraestrutura continua sensível.

A exclusão remove os dados ativos em cascata e solicita a remoção da conta pelo Supabase. Backups seguem a retenção do serviço. Uma falha remota pode exigir nova tentativa em **Configurações → Minha conta**, com o workspace já indisponível. Após alterar a senha, o aplicativo encerra a sessão local e solicita revogação global; tokens de acesso já emitidos podem continuar válidos até expirarem conforme a configuração do Supabase. As heurísticas de ingestão dão proteção parcial contra instruções embutidas. Cobertura e validade de citações não medem precisão factual.

As mutações do navegador verificam a origem. O servidor valida entradas e limita uploads a 2 MB, 25 páginas e 48 passagens. Consultas usam parâmetros, e textos de usuários e fontes são renderizados como texto. As rotas de autenticação têm limites por destinatário e por instância. As cotas de Gemini são por workspace privado, e uma conversa só pode ter uma resposta em andamento. O cadastro aberto ainda exige validação de abuso e do fluxo de sessão contra a infraestrutura real.

O canal web fictício foi validado no Chromium em duas origens locais. O identificador do canal seleciona a configuração. Uma sessão expira em 24 horas e o token autoriza apenas um histórico. A origem limita a incorporação. A prévia com Gemini exige a sessão do proprietário do workspace em localhost além do token, da allowlist e das cotas por visitante e workspace. O nome de exibição pode identificar o autor de uma resposta humana. O e-mail de login não é usado como identificação pública.

O agente separa regras de sistema, orientação de estilo, mensagens e passagens. Instruções embutidas reconhecidas são removidas na importação e na recuperação. Diretivas conhecidas recebem uma resposta local. As verificações de citações cobrem a integridade das referências. A cobertura de ataques e a correção factual exigem avaliações adicionais.

Uploads de logotipo, foto e avatar e organização de documentos em pastas ficaram fora desta candidata. O site público com acesso generativo também ainda precisa de controles contra abuso distribuído e de homologação em HTTPS antes de usar a cota de um workspace.
