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

O repositório público já aponta para o site de demonstração e ainda não tem tópicos. A branch pública padrão permanece `main`. A implantação existente respondeu HTTP 200 em `/`. O atalho `/demo` pertence à candidata. [Repositório público](https://github.com/oliverzxr/context-ai)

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
| Homologação manual do mantenedor com Supabase real | Cadastro, SMTP e recuperação de senha com reaproveitamento da sessão após senha rejeitada. Perfil, onboarding, workspace e configurações preservados. A rodada com duas contas verificou separação na interface, BYOK independente, RAG contextual com documentos fictícios, encaminhamento, atendimento bidirecional e recusa de login após excluir a conta descartável. |
| Vitest e Playwright | 28 testes Vitest, 25 testes de navegador da demonstração e cinco testes de conta com Auth simulado. Incluem repetição idempotente, encerramento e reabertura em sessão nova, transparência de evidências para o operador, isolamento de sessão e cache, acessibilidade e três formatos de arquivo. |
| Integração Gemini real | Um teste Playwright com Auth simulado e Google real. Verificou Gemini 3.1 e 3.5 Flash-Lite, Embedding 2, arquivos sintéticos, citações no operador, privacidade das fontes no widget, continuidade, mascaramento, remoção da chave e acesso cruzado bloqueado. |
| PostgreSQL nativo | Migrações no PostgreSQL de homologação com TLS cliente–pooler e pgvector. A inspeção encontrou 13 tabelas com RLS. Em transações revertidas, workspaces fictícios demonstraram escopo do papel restrito e bloqueio de leitura e alteração cruzada. A migração atual permite sessões sem conversa até a primeira mensagem e preserva os registros existentes. |
| Build e avaliação | Lint, typecheck, build de produção e build de homologação passaram. A avaliação Python passou nos 13 casos sintéticos e os indicadores operacionais permaneceram iguais. |

### Regressão de cobertura no Gemini 3.5 Flash-Lite

A reprodução com documentos fictícios recuperou o PDF nas duas perguntas sobre etapas de pagamento, mas a versão anterior deixou ambas sem citação. Nas perguntas compostas que mencionavam meios de pagamento, `paymentCoverage` assumia o controle antes da geração. O ramo procurava menções literais a parcelas e descartava assuntos independentes, como o preço do catálogo. Na pergunta simples, o contrato de texto livre com `INSUFFICIENT` e a exigência de marcadores no fim de linhas podiam levar à mesma contingência. Uma chamada isolada ao prompt antigo com uma única passagem retornou a resposta correta, então o comportamento da geração nesse caminho não era determinístico. A classificação roteou as perguntas como consultas à base, e a persistência aplicou a decisão recebida.

O Gemini agora retorna partes documentadas com referências e partes sem cobertura em campos separados. O servidor verifica que as referências e os trechos existem, confere os valores numéricos citados e atribui os marcadores antes de aplicar a contingência. A resposta e as citações sobrevivem ao encaminhamento. A verificação de proveniência reduz o risco de citações fabricadas e tem cobertura limitada sobre inferências semânticas. A demonstração extrativa e as avaliações generativas têm casos separados.

Nesta rodada passaram 33 testes Vitest, 25 testes Playwright da demonstração na repetição serial, cinco testes de conta com Auth simulado e três testes com o Gemini real. Os dois novos cenários com Gemini 3.5 Flash-Lite cobrem questões simples, paráfrases, perguntas compostas com cobertura total ou parcial e uma lacuna completa. Um deles confirma que preço e citação persistem junto ao evento de encaminhamento no Inbox. O executor Python passou nos 13 casos sintéticos com indicadores operacionais inalterados.

### Homologação manual restante

1. Na porta 3220, use uma conta de homologação com políticas fictícias. Pergunte pelas formas de pagamento quando a base documenta apenas o parcelamento. Confira que o Playground cita os termos disponíveis e informa a lacuna sobre os meios de pagamento.
2. Abra a prévia do widget sem enviar mensagem e confira que a fila não ganhou uma conversa. Peça atendimento humano, assuma e responda no Inbox, devolva ao agente e resolva. Verifique que a IA pausa, que o Inbox mantém as evidências antigas, que o visitante pode iniciar novo atendimento e que o histórico anterior continua disponível.
3. Em uma janela sem sessão e depois em outra conta descartável, abra a prévia privada e confirme o aviso de indisponibilidade. Para liberar funções públicas, conclua a validação das APIs em HTTPS e dos registros dependentes após exclusão, com uma conta descartável nova e sem alterar o workspace principal.

### Integração e publicação

1. Após aprovação, envie a branch candidata e abra um PR para `main`. Aguarde o GitHub Actions com PostgreSQL 17 e pgvector. O workflow existente inicia um banco próprio e roda Vitest, Playwright e builds, sem apontar para os bancos reais. A rodada oficial no commit candidato ainda está pendente.
2. Revise a prévia Vercel em ambiente separado, com dados isolados, `PUBLIC_DEMO=true` e sem variáveis Gemini, Auth ou flags de prévia privada. Valide demonstração, importação permitida, RAG extrativo e saúde do banco. Se a prévia usar banco nativo, aponte para um banco destinado à prévia.
3. Após nova aprovação, integre a branch, publique a demonstração e valide o URL público. Se a verificação falhar, restaure a implantação anterior. Só então aplique descrição, website e topics propostos e publique a tag e a release v1.0.0.

## Limites e operação

A demonstração é anônima, fictícia e usa respostas extrativas. O produto privado oferece um workspace por conta. Times, OAuth do Google, automações externas e faturamento estão fora da candidata. O banco aplica RLS ao papel de acesso privado, além da associação servidor–conta. A aplicação conserva um papel privilegiado para migração, provisionamento e exclusão, portanto o acesso às credenciais de infraestrutura continua sensível.

A exclusão remove os dados ativos em cascata e solicita a remoção da conta pelo Supabase. Backups seguem a retenção do serviço. Uma falha remota pode exigir nova tentativa em **Configurações → Minha conta**, com o workspace já indisponível. Após alterar a senha, o aplicativo encerra a sessão local e solicita revogação global; tokens de acesso já emitidos podem continuar válidos até expirarem conforme a configuração do Supabase. As heurísticas de ingestão dão proteção parcial contra instruções embutidas. Cobertura e validade de citações não medem precisão factual.

As mutações do navegador verificam a origem. O servidor valida entradas e limita uploads a 2 MB, 25 páginas e 48 passagens. Consultas usam parâmetros, e textos de usuários e fontes são renderizados como texto. As rotas de autenticação têm limites por destinatário e por instância. As cotas de Gemini são por workspace privado, e uma conversa só pode ter uma resposta em andamento. O cadastro aberto ainda exige validação de abuso e do fluxo de sessão contra a infraestrutura real.

O canal web fictício foi validado no Chromium em duas origens locais. O identificador do canal seleciona a configuração. Uma sessão expira em 24 horas e o token autoriza apenas um histórico. A origem limita a incorporação. A prévia com Gemini exige a sessão do proprietário do workspace em localhost além do token, da allowlist e das cotas por visitante e workspace. O widget recebe uma visão restrita das mensagens, status e identidade adequados ao visitante. As passagens, referências estruturadas e sinais de segurança ficam no painel autorizado. [Medições e escolha da sincronização](desempenho.md)

O agente separa regras de sistema, orientação de estilo, mensagens e passagens. Instruções embutidas reconhecidas são removidas na importação e na recuperação. Diretivas conhecidas recebem uma resposta local. As verificações de citações cobrem a integridade das referências. A cobertura de ataques e a correção factual exigem avaliações adicionais.

Uploads de logotipo, foto e avatar e organização de documentos em pastas ficaram fora desta candidata. O site público com acesso generativo também ainda precisa de controles contra abuso distribuído e de homologação em HTTPS antes de usar a cota de um workspace.
