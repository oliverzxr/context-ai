# ContextAI v1.1 Public Beta

[Release v1.0](release-v1.md) · [Configuração de contas](account-setup.md) · [Roadmap](roadmap.md) · [Demonstração pública](https://context-ai-flax.vercel.app/demo)

A candidata reaproveita Supabase Auth, PostgreSQL com pgvector, workspaces individuais e o RAG com Gemini BYOK da v1.0. O piloto é destinado a adultos no Brasil que queiram avaliar a aplicação em contexto profissional, com documentos de teste. O acesso anônimo usa uma sessão própria e mantém a demonstração extrativa com dados fictícios. O Inbox privado depende de uma conta confirmada e só usa a chave Gemini cadastrada pelo titular do workspace. O widget generativo fica restrito à homologação local.

## Decisões de engenharia

| Decisão | Intenção e mecanismo |
| --- | --- |
| Uma origem HTTPS por ambiente de contas | A Vercel exige opt-in explícito, o host canônico e o protocolo HTTPS encaminhado pela plataforma. A API verifica também a origem das escritas, e o navegador recebe cookies de sessão `__Host`, Secure, HttpOnly e SameSite=Lax. URLs alternativas não liberam o workspace. Auth e banco precisam pertencer ao mesmo projeto Supabase. |
| Teto de contas no banco de Auth | A migração cria um contador privado e começa com o cadastro suspenso. Um trigger no `auth.users` aplica um `UPDATE` condicional dentro da mesma transação do cadastro. Chamadas concorrentes disputam a mesma linha e uma transação desfeita devolve a vaga. Todas as contas, inclusive pendentes de confirmação, ocupam vaga. Excluir uma conta libera uma vaga. |
| Cotas por tipo de recurso | A aplicação usa transações e incrementos condicionais no PostgreSQL para limitar e-mails e operações privadas entre instâncias. Novos registros podem reservar até metade da cota de e-mail por hora e por dia. O restante fica disponível a reenvios e recuperação. Os limites do Supabase Auth e do SMTP continuam valendo para chamadas que chegam diretamente ao provedor. |
| Escopo e ciclo de vida dos dados | A sessão do Supabase identifica a conta verificada e o servidor resolve seu workspace. A aplicação usa o papel `contextai_runtime` e configura o workspace dentro da transação. As policies RLS restringem acessos ao escopo. As consultas de documentos, conversas e embeddings também filtram pelo workspace. A migração vincula o proprietário a `auth.users` com chave estrangeira, o que impede uma requisição atrasada de recriar um workspace após exclusão. Mantenha a Data API desativada no projeto dedicado. |
| Credenciais vinculadas ao workspace | A chave Gemini é cifrada com AES-256-GCM e o ID do workspace entra como dado autenticado. A API devolve apenas os quatro últimos caracteres quando disponíveis. O modo privado usa a mesma credencial para embeddings e geração, com uma operação de IA em andamento por workspace. O modo legado com chave global é local e independente. |
| Evidência verificável | O RAG recupera passagens do workspace e valida as citações geradas contra os trechos recuperados. A validação reduz respostas sem fonte. Citações válidas ainda podem sustentar respostas incompletas ou refletir um documento malicioso. O modelo não recebe acesso ao banco, a credenciais ou a ferramentas. |

No modo hospedado, o cadastro exige geolocalização BR fornecida pela Vercel e registra a declaração de maioridade no perfil de Auth. As chamadas Gemini exigem as duas condições. Contas legadas ainda podem fazer login e remover a chave. Use novas contas de teste que declarem a elegibilidade pela interface para homologar Gemini. A geolocalização é aproximada e a idade é autodeclarada. Confirme origem, HTTPS e geolocalização no ambiente real com o domínio canônico. [Cabeçalhos da Vercel](https://vercel.com/docs/headers/request-headers)

## Infraestrutura, dados e custo

- **Vercel Hobby.** Compatível com uso pessoal e não comercial, sujeito às regras do plano. Mantenha a demonstração no projeto atual e use uma prévia separada para homologar as contas. O comportamento ao esgotar cotas pode interromper o acesso. [Plano Hobby](https://vercel.com/docs/plans/hobby) · [Termos da Vercel](https://vercel.com/legal/terms)
- **Supabase Free.** A franquia publicada inclui dois projetos ativos, banco de 500 MB por projeto e pausa após uma semana de inatividade. Mantenha a homologação isolada da demonstração. O plano gratuito não inclui backups diários automáticos. Valide a retomada do projeto e faça um exercício de recuperação com dados sintéticos antes de abrir vagas. [Preços e limites](https://supabase.com/pricing) · [Termos do Supabase](https://supabase.com/terms)
- **Gemini BYOK.** O piloto depende dos termos aplicáveis a uso profissional por adultos em regiões elegíveis. A oferta inicial limita-se ao Brasil. Para o EEE, o Reino Unido e a Suíça, os termos exigem serviços pagos ao disponibilizar clientes da API. Cada participante usa sua própria chave e assume cotas e eventuais cobranças do seu projeto Google. Confirme no Google AI Studio que os projetos de teste estão no nível gratuito e sem faturamento ativo. [Termos Gemini](https://aistudio.google.com/docs/terms) · [Regiões](https://aistudio.google.com/docs/available-regions) · [Faturamento](https://ai.google.dev/gemini-api/docs/billing)
- **Dados processados.** A aplicação extrai o texto dos documentos e envia passagens para gerar embeddings. Na consulta generativa, o Gemini recebe a pergunta, as passagens recuperadas e o contexto aplicável. No nível gratuito, o Google pode usar entradas e respostas para melhorar produtos e pode submetê-las a revisão humana. Use documentos sintéticos ou públicos e evite dados pessoais, sensíveis, confidenciais e segredos. Os documentos, índices e conversas da conta ficam no PostgreSQL da aplicação. A exclusão no ContextAI não controla retenção em terceiros. [Termos de tratamento de dados do Gemini](https://aistudio.google.com/docs/terms)

As cotas atuais por workspace são 10 documentos e 2 MiB por arquivo, com até 25 páginas, 24 mil caracteres e 48 passagens por documento. A aplicação aceita até 96 passagens para embeddings por dia, 8 operações de importação ou reindexação por dia e 48 operações de chat ou credencial por dia. O Inbox limita 50 conversas e 60 mensagens por conversa. São proteções do aplicativo. O espaço livre do banco, o uso de funções e as franquias do Google são medidos pelos provedores. [Configuração](../src/server/config.ts) · [Cotas no banco](../src/server/store.ts)

### SMTP transacional

| Opção | Franquia publicada e condição real de entrega |
| --- | --- |
| SMTP padrão do Supabase | Limitado atualmente a 2 envios por hora e endereços autorizados da equipe do projeto. Adequado a verificações internas. [SMTP do Supabase](https://supabase.com/docs/guides/auth/auth-smtp) |
| Gmail pessoal dedicado | Pode entregar a caixas reais sem domínio próprio em um ensaio curto. Requer verificação em duas etapas e senha de app disponível nessa conta. O Google documenta bloqueios de envio acima de 500 mensagens por dia, além de bloqueios por abuso e entregabilidade. Trate 500 como um teto documentado, sem garantia de capacidade. [Senha de app](https://support.google.com/accounts/answer/185833) · [Limites do Gmail](https://support.google.com/mail/answer/22839) |
| Mailtrap Email Sandbox | Recebe mensagens em uma caixa de teste do serviço. Útil para inspecionar conteúdo e OTP, sem comprovar entrega a duas caixas externas. [Email Sandbox](https://mailtrap.io/pricing/?tab=email-sandbox) |
| Resend Free | Até 100 mensagens por dia e 3 mil por mês. O domínio de testes `resend.dev` envia só para o titular da conta. Para duas caixas externas, verifique um domínio que você já controla e configure o remetente nele. [Plano Free](https://resend.com/pricing) · [Restrição do domínio de testes](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) |
| Brevo Free | Até 300 mensagens por dia, compartilhadas com outros envios da conta. Verifique a ativação transacional, a autenticação do domínio e a entrega. A substituição de remetente que a Brevo aplica a certos endereços não autenticados é temporária. [Franquia Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) · [SMTP](https://help.brevo.com/hc/en-us/articles/115000188150-Troubleshooting-Issues-with-Brevo-SMTP) · [Requisitos de remetente](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders) |

O ambiente de homologação já tem SMTP do Gmail configurado. Confirme que a conta remetente é dedicada e que a senha de app continua válida antes de enviar OTPs. O Gmail é suficiente para tentar a homologação em baixo volume. Reavalie entregabilidade, requisitos do provedor e segurança da credencial antes de usá-lo para o público. Se houver domínio próprio existente, Resend é uma opção para o piloto. Confira SPF, DKIM e DMARC conforme o provedor escolhido. A homologação pode seguir sem contratação ou registro de domínio.

Se for necessário substituir o remetente, ative a verificação em duas etapas na conta Gmail dedicada e gere uma senha de app chamada `ContextAI staging SMTP`. No projeto `context-ai-staging`, abra **Authentication → Emails → SMTP Settings**, mantenha **Enable custom SMTP** ligado e use estes campos. [Painel Supabase](https://supabase.com/dashboard/projects) · [Gerar senha de app](https://myaccount.google.com/apppasswords) · [Servidor Gmail e portas TLS](https://support.google.com/a/answer/176600)

| Campo | Valor |
| --- | --- |
| Sender email address | Endereço completo da conta dedicada `@gmail.com` |
| Sender name | `ContextAI Staging` |
| Host | `smtp.gmail.com` |
| Port number | `465` com TLS implícito |
| Username | O mesmo endereço Gmail completo |
| Password | Senha de app gerada para a homologação |

Insira a senha diretamente no painel. Mantenha o limite de 4 e-mails por hora em **Authentication → Rate Limits** e o orçamento da aplicação em 20 tentativas por dia. A senha de app deve ser revogada ao desativar o remetente de teste. A troca da senha principal da conta Google revoga as senhas de app. Inspecione spam e devoluções ao validar as duas caixas.

## Preparar uma prévia remota após aprovação

A homologação remota precisa de um alias HTTPS fixo na Vercel e de acesso temporário às duas pessoas de teste. A prévia executará a candidata com credenciais e dados sintéticos exclusivos do projeto de homologação Supabase. O escopo externo inclui as variáveis da prévia, o trigger no banco de Auth, a origem, os templates de e-mail e o SMTP do Supabase de homologação. Esses ajustes ocupam as franquias gratuitas e o trigger bloqueia a criação de contas desse projeto até o operador abrir a inscrição. Nenhuma etapa usa credenciais de produção da demonstração.

1. No Supabase de homologação, confirme o estado e a franquia do projeto. Use e-mail com confirmação obrigatória e desative login anônimo e provedores de identidade que o ContextAI não usa. Sob **Authentication → URL Configuration**, use a origem HTTPS exata da prévia como **Site URL**, sem curingas desnecessários. Configure código `{{ .Token }}` nos templates de confirmação e recuperação. [Configuração local e templates](account-setup.md) · [Teste de fluxos de Auth](https://supabase.com/docs/guides/auth/testing-auth-flows)
2. Em **Authentication → SMTP Settings**, informe o host, a porta, o usuário, a credencial e o endereço remetente do serviço gratuito verificado. Em **Authentication → Rate Limits**, alinhe o limite de envio e o intervalo por destinatário ao serviço usado, deixando margem para recuperação. Para o piloto, 4 tentativas por hora e 20 por dia na aplicação são um ponto de partida se houver capacidade confirmada. Se o Supabase oferecer proteção antiabuso compatível com o fluxo servidor a servidor, valide-a com os dois testadores. CAPTCHA exige integração do token nas telas e só deve ser ativado quando o fluxo correspondente estiver validado. [Limites do Auth](https://supabase.com/docs/guides/auth/rate-limits) · [CAPTCHA no Auth](https://supabase.com/docs/guides/auth/auth-captcha)
3. Confirme que `contextai.workspaces` já existe no banco de homologação. Em projeto novo, abra a demonstração da prévia com o mesmo banco e com Auth desligado uma vez para inicializar o schema. No SQL Editor do projeto dedicado, aplique [public-beta-signup.sql](../scripts/sql/public-beta-signup.sql) como operador. O script conta as contas existentes durante a troca atômica de triggers e encerra a transação se houver workspaces privados sem proprietário no Auth. No primeiro uso, o cadastro fica fechado. Reaplicar o script reconcilia o contador e preserva o estado atual.
4. Configure as variáveis **apenas** no ambiente da prévia. Use `CONTEXTAI_AUTH_ENABLED=true`, `CONTEXTAI_HOSTED_AUTH=true` e a origem exata em `CONTEXTAI_AUTH_ORIGIN`. Use `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` e `DATABASE_URL` do mesmo projeto. O pooler de transações usa porta 6543 e TLS com verificação de certificado. Configure `CONTEXTAI_AUTH_EMAILS_PER_HOUR`, `CONTEXTAI_AUTH_EMAILS_PER_DAY` e `CONTEXTAI_AUTH_EMAIL_COOLDOWN_SECONDS` conforme medição do SMTP. Use `CONTEXTAI_ACCOUNT_BYOK=true` e uma `CONTEXTAI_KEY_ENCRYPTION_KEY` independente, gerada com 32 bytes aleatórios em base64url, quando for testar Gemini. Guarde os segredos no ambiente de servidor. Deixe `GOOGLE_GENERATIVE_AI_API_KEY` sem valor nesse ambiente. Reserve `CONTEXTAI_STAGING=true` para o comando de homologação local, que altera o diretório de saída do Next.js.
5. Verifique a interface com o cadastro fechado. Pelo SQL Editor, confira `enabled`, `accounts` e `account_limit` em `contextai.signup_gate`; compare o contador com `count(*)` de `auth.users`. Para o ensaio, ajuste o teto para o número existente mais duas vagas, se estiver dentro do orçamento de recursos.

```sql
-- Exemplo para um projeto sem contas preexistentes.
UPDATE contextai.signup_gate SET enabled = true, account_limit = 2 WHERE singleton;

-- Fecha novas inscrições; quem já tem conta conserva login e recuperação.
UPDATE contextai.signup_gate SET enabled = false WHERE singleton;
```

### Homologação de ponta a ponta

1. Use dois perfis de navegador, duas caixas externas autorizadas e duas chaves Gemini de projetos Google independentes. Os testadores digitam OTPs e chaves diretamente na interface. Registre data, código da candidata, operação, status e resultado esperado, ocultando e-mails, cookies e segredos nas evidências.
2. Para cada conta, valide cadastro, confirmação, login e recuperação por e-mail. Verifique OTP incorreto, expirado e consumido, mudança de senha, logout e remoção de cookies. Confirme revogação do refresh token e recusa de sessão expirada. JWTs emitidos podem seguir válidos até expirar conforme as regras do Supabase. [Sessões do Supabase](https://supabase.com/docs/guides/auth/sessions)
3. Cadastre cada chave e importe documentos sintéticos com títulos e respostas diferentes. Compare os registros de uso dos dois projetos Google e valide que os embeddings e a geração debitam apenas o projeto correspondente. Compare texto, página e trecho citado com o arquivo original.
4. Inspecione as bibliotecas e o Inbox em ambos os perfis. Verifique autorização da API com IDs de teste pertencentes ao outro workspace e compare com as policies RLS no banco de homologação, usando o papel de execução sob escopo. Inclua documentos, conversas, embeddings e credenciais no ensaio.
5. Troque e remova a chave A. Confirme que a conta A fica sem acesso ao Gemini após a remoção e que a conta B continua operando. Verifique recusas, indisponibilidade, limites e a integridade de logs e respostas. Use casos sintéticos de instruções indevidas em mensagens e documentos para inspecionar bloqueios e fidelidade à fonte.
6. Exclua a conta A e verifique que a remoção cobre Auth, credencial, biblioteca, embeddings, conversas e autorizações de recuperação. Garanta que uma falha temporária no apagamento do Auth possa ser repetida sem devolver acesso aos dados locais. Verifique que a conta B segue íntegra e que a vaga de A foi liberada. Feche o cadastro e confirme login, recuperação e demonstração.

## Decisão de publicação

- [ ] CI da candidata aprovado, incluindo PostgreSQL e pgvector nativos, e prévia HTTPS canônica confirmada com cookies seguros, escopo RLS e demonstração funcionando.
- [ ] Dois cadastros e duas recuperações por SMTP real em caixas externas autorizadas, com cota compatível com os limites registrados.
- [ ] Duas contas e dois projetos Gemini aprovados nos cenários de BYOK, isolamento, exclusão, sessão e falhas acima. Nenhuma chave global no ambiente de contas.
- [ ] Operador confirmou região e público elegíveis, aviso de privacidade, tratamento e retenção nos provedores e contato para exclusão e incidentes. Restaurou um backup sintético ou confirmou que o piloto opera com dados descartáveis e uma política clara de perda de dados.
- [ ] Operador verificou vagas, tamanho do banco, limites de funções e SMTP, desligamento de inscrições e acesso à demonstração. Aprovação explícita para publicar.

A suspensão de inscrições limita crescimento persistente, mas contas pendentes ainda podem ocupar vagas. Um ataque distribuído pode consumir SMTP, saturar funções ou derrubar a prévia mesmo quando as cotas por conta funcionam. Para um piloto acompanhado, comece com poucas vagas e janela curta. Se houver abuso, suspenda inscrições e revise as contas pendentes e os limites no Supabase. Considere CAPTCHA e proteção de borda antes de ampliar o acesso. Em incidente com IA ou credenciais, desligue o BYOK nesse ambiente. Em incidente de autenticação, desligue o suporte hospedado; a demonstração continua disponível. Analise logs com metadados operacionais e mantenha credenciais e conteúdo dos usuários fora das evidências.

## Resultado da rodada local

| Verificação | Resultado em 11 de dezembro de 2026 |
| --- | --- |
| Lint, TypeScript, build de produção e Vitest | Aprovados. Vitest executou 35 testes, incluindo RLS, credenciais e recuperação sem serviços externos. |
| Migração em PostgreSQL 17 nativo | Aprovada em banco descartável. Com uma conta preexistente e teto de três, duas de oito inserções concorrentes foram aceitas. Também foram verificados pausa, rollback, liberação da vaga, exclusão do workspace e recusa de um proprietário já removido. |
| Playwright | 26 testes de regressão aprovados. No conjunto de Auth, 7 aprovados com Supabase Auth simulado. O cenário de dois usuários usou Gemini simulado para confirmar chaves distintas, indexação, citações, troca e remoção de chave, operações cruzadas e falhas do provedor. Três testes de Gemini real ficaram desativados. |
| Avaliação da demonstração extrativa | 13 de 13 casos do corpus local aprovados, incluindo instruções embutidas em documentos e mensagens. As métricas operacionais ficaram iguais. A URL pública respondeu HTTP 200 e retornou o Inbox da v1.0. |
| Homologação remota da v1.1 | Resultado atualizado na seção de homologação HTTPS abaixo. |

Com Node 24, os comandos locais são `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` e `npm run test:auth`. Rode Playwright com Chromium instalado. Para repetir a avaliação extrativa, inicie a demonstração em loopback e execute `python scripts/evaluate.py --base-url http://localhost:3000 --output .data/eval-result.json`. O [workflow de CI](../.github/workflows/ci.yml) usa PostgreSQL nativo com pgvector e um banco descartável separado para a migração de cadastro.

## Evidências da homologação HTTPS

Rodada de 11 de dezembro de 2026 na revisão `e6bed57dec210123a7baea3bf09fc0a9a2bc1794`. A branch da candidata desativa deploy Git automático para evitar que o projeto da demonstração crie uma prévia da Beta.

| Verificação | Resultado observado |
| --- | --- |
| GitHub Actions | CI concluído com sucesso, incluindo lint, typecheck, testes, PostgreSQL 17 com pgvector, concorrência do cadastro, build e Playwright. [Execução](https://github.com/oliverzxr/context-ai/actions/runs/48816980341) · [PR de rascunho](https://github.com/oliverzxr/context-ai/pull/2) |
| Vercel | Preview em estado `READY` no projeto isolado `context-ai-beta-staging`, no plano Hobby. Sem sessão da Vercel, a página inicial e a API privada redirecionaram para autenticação da Vercel. Com sessão da Vercel e sem sessão do ContextAI, abrir `/app` redirecionou para login. A recuperação e o Inbox da demonstração abriram em HTTPS. [Prévia](https://context-ai-beta-staging-git-codex-v1-1-public-beta-tryhard1.vercel.app) |
| Isolamento do hostname | Uma tentativa inicial foi marcada como Production pela API no projeto isolado, que não recebeu variáveis de produção. O firewall agora permite apenas o hostname canônico da prévia nesse projeto. O endereço alternativo testado retornou HTTP 403. Um build de Preview também falhou porque o perfil de staging local alterava o diretório de saída do Next.js. O build verificado usa o diretório padrão na Vercel. |
| Supabase de homologação | O pooler apresentou certificado válido. O banco usa pgvector 0.8.2, tem 14 tabelas do schema `contextai` com RLS e ficou com os dois triggers do cadastro ativos e a chave estrangeira validada. Uma inserção sintética com o cadastro fechado foi recusada pelo trigger e a transação foi revertida. O mesmo workspace apareceu no seu próprio escopo e ficou invisível em outro escopo, sem criar contas de teste. |
| Supabase Auth | Site URL atualizado para a origem canônica, cota de envio ajustada e página de cadastro confirmada como fechada. Os templates existentes têm referência a OTP. O SMTP está apontado para Gmail. Entrega em caixa externa ainda não foi verificada. |
| Demonstração pública | O endpoint publicado retornou HTTP 200. As refs de `main` e `v1.0.0` seguiram nos commits originais. [Demonstração](https://context-ai-flax.vercel.app/demo) |

A próxima etapa exige duas caixas de teste autorizadas e dois projetos Gemini independentes. Valide primeiro se o Gmail configurado é dedicado e não use credenciais pessoais. Para verificar o cadastro sem abri-lo ao público, limite as admissões de teste aos dois endereços autorizados no banco de homologação. Digite cada chave Gemini diretamente em **Agente → Provedor de IA** na conta de teste correspondente. A entrega de OTP, a sessão autenticada, a revogação, o RAG generativo e a exclusão em dois workspaces reais continuam pendentes.

### Admissão restrita para o ensaio

Em 12 de dezembro de 2026, a lista temporária de dois endereços autorizados foi instalada somente no Supabase de homologação. O trigger do banco cruza o endereço normalizado com resumos criptográficos sob salt, exige prazo vigente e consome a vaga na mesma transação. A tabela da lista usa RLS e os papéis da Data API não têm acesso. O teto de duas contas reserva uma vaga nova, pois a conta B já estava confirmada. Mesmo chamadas diretas ao Supabase Auth passam pelo trigger. A [prévia](https://context-ai-beta-staging-git-codex-v1-1-public-beta-tryhard1.vercel.app) exige autenticação da Vercel.

No PostgreSQL remoto, uma inserção de controle foi recusada, uma inscrição elegível foi aceita e revertida, e a mesma inscrição foi recusada com a lista vencida na transação de teste. A conexão ao pooler validou TLS. Esses resultados verificam o controle de admissão. As inserções de teste no banco não passam pelo envio de e-mail do Auth.

O pedido real de recuperação da conta B foi executado pela interface HTTPS. O Auth retornou HTTP 500 no envio, também reproduzido em chamada de diagnóstico ao Supabase. O log do Auth registrou a recusa SMTP `534 5.7.9 WebLoginRequired` do Gmail. A entrega de OTP não foi confirmada. Entre no Gmail dedicado pelo navegador e resolva o alerta de segurança, se houver. Se for preciso substituir a credencial, gere uma senha de app nessa conta e insira-a diretamente no campo **Password** do SMTP do Supabase de homologação. [Códigos SMTP do Gmail](https://support.google.com/mail/answer/3726730) · [Senha de app](https://support.google.com/accounts/answer/185833)

Após a restauração da conta remetente e a substituição da senha de app, uma nova solicitação pela prévia HTTPS avançou para a tela de verificação. Uma consulta aos metadados do Gmail confirmou a chegada da nova mensagem na caixa B em 12 de dezembro de 2026, por volta das 14h27, horário de Brasília. O código e o corpo da mensagem ficaram fora das evidências.

Na rodada seguinte, o titular confirmou a recuperação e o login de B, além do recebimento e uso do OTP de cadastro de A. O Supabase confirmou os dois e-mails e os dois workspaces distintos. A tinha onboarding e zero conversas na resposta da API privada. B conservava conversas preexistentes. O operador encerrou a janela de inscrição depois de preencher as duas vagas e registrou, com autorização, a declaração de elegibilidade da conta B no ambiente de teste.

| Verificação real | Evidência |
| --- | --- |
| Sessão na API HTTPS | A requisição autenticada de A a `/api/private/workspace` retornou a conta esperada e o workspace vazio. A identidade e o conteúdo da resposta ficaram fora do registro público. |
| Logout e revogação | O logout de A redirecionou ao login, inclusive ao reabrir `/app`. O Auth passou de uma sessão e um refresh token ativo de A para zero. B continuou com uma sessão e um refresh token ativo. |
| OTP incorreto | O Supabase rejeitou um código de controle inválido para a confirmação de A e para a recuperação de B, com HTTP 403 e `otp_expired` nos dois casos. Nenhuma sessão foi emitida. |
| Isolamento sob RLS | Com o papel real de execução no PostgreSQL de homologação, cada escopo viu seus registros de conversas, documentos, chunks e credenciais e retornou zero registros no escopo cruzado. Atualizações cruzadas de conversa afetaram zero linhas em ambas as direções. A transação de teste foi revertida. |

Abas do mesmo perfil compartilham os cookies do mesmo hostname. Repita o ensaio completo da API e do navegador em perfis independentes. O ensaio de RLS usou valores sintéticos e não acionou o Gemini. O replay e a expiração de OTP e a expiração de sessão ainda precisam de evidência própria, além dos testes automatizados.

O prazo da lista desta rodada termina em 14 de dezembro de 2026 às 10h51, no horário de Brasília. Ao terminar a rodada, suspenda novas inscrições com `enabled=false` em `contextai.signup_gate`. O [SQL de homologação](../scripts/sql/staging-signup-allowlist.sql) recebe salt e resumos por variáveis da transação. Execute-o apenas no projeto de homologação. Não publique os valores nem as identidades dos testadores.

### Documentos para o ensaio de RAG

| Conta | Documento sintético | Resultado esperado |
| --- | --- | --- |
| A | [Aurora](../tests/fixtures/public-beta/aurora.txt) | Perguntar pelo prazo de inspeção do sensor Lume deve retornar 11 dias úteis e citar Aurora. |
| B | [Meridiano](../tests/fixtures/public-beta/meridiano.txt) | Perguntar pelo prazo de calibração do medidor Prisma deve retornar 17 dias úteis e citar Meridiano. |

Crie dois projetos Google Cloud distintos, um para A e outro para B. Em **Projects** no Google AI Studio, importe os dois projetos e confira a coluna **Billing Tier** em cada um. Mantenha **Free Tier** e deixe o faturamento desligado. Em **API Keys**, selecione o projeto correto ao gerar cada chave. Na prévia, conecte cada credencial diretamente no painel Gemini do workspace correspondente. [Criar projeto](https://console.cloud.google.com/projectcreate) · [AI Studio Projects](https://aistudio.google.com/projects) · [API Keys](https://aistudio.google.com/apikey) · [Faturamento do Gemini](https://aistudio.google.com/docs/billing)

Importe somente o documento da conta correspondente. Pergunte também pelo assunto da outra conta. A resposta deve indicar falta de evidência e não deve citar o arquivo do outro workspace. Confira as chamadas de embeddings e geração nos dois projetos Gemini.
