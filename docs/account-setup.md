# Configurar contas e BYOK

[README em português](../README.md) · [English README](../README.en.md) · [Homologação HTTPS da Public Beta](public-beta.md)

## Homologação local isolada

Para usar o projeto **context-ai-staging** sem reconfigurar as prévias existentes, acrescente apenas estas quatro variáveis ao `.env.local` ignorado pelo Git. Os nomes com prefixo `STAGING_` são lidos exclusivamente pelo comando de homologação.

```dotenv
STAGING_SUPABASE_URL=https://PROJECT_REF.supabase.co
STAGING_SUPABASE_PUBLISHABLE_KEY=
STAGING_SUPABASE_SECRET_KEY=
STAGING_DATABASE_URL="postgresql://postgres.PROJECT_REF:SENHA_CODIFICADA@POOLER:6543/postgres?sslmode=verify-full"
```

- Copie a URL do projeto no painel **Connect**. Use o identificador técnico do projeto que aparece no host.
- Em **Project Settings → API Keys**, copie a chave **Publishable** (`sb_publishable_…`) e a **Secret** (`sb_secret_…`) do mesmo projeto. A chave Secret fica no servidor e permite concluir a exclusão de conta.
- Em **Connect → Transaction pooler → URI**, copie o host e usuário fornecidos pelo painel. Substitua o marcador inteiro, incluindo os colchetes, pela senha do banco. Codifique os caracteres reservados da senha uma vez na URI, como `@` em `%40`, `#` em `%23` e `%` em `%25`.
- Em **Authentication → URL Configuration → Site URL**, use `http://localhost:3220` no projeto de homologação. A demonstração local continua em `http://localhost:3216`.

```sh
npm run start:staging -- --check
npm run start:staging -- --build
npm run start:staging
```

A primeira etapa valida o formato das variáveis e a correspondência do projeto entre a URL e o pooler. O build vai para `.data/staging-build` e recebe uma assinatura dos arquivos-fonte. O processo recusa iniciar com build incompatível com os arquivos atuais. A homologação abre em [localhost:3220](http://localhost:3220), com banco e nomes de cookies separados. Gemini e o widget privado começam desligados.

### Ativar BYOK e o widget privado em homologação

Use um arquivo `.env.staging.local` separado e ignorado pelo Git. Para uma instalação nova, este comando do CMD cria o arquivo sem imprimir a chave e recusa substituir um arquivo existente. Preserve o arquivo se já houver credenciais cadastradas.

```cmd
node -e "const fs=require('node:fs'), c=require('node:crypto'); fs.writeFileSync('.env.staging.local', 'STAGING_ACCOUNT_BYOK=true\nSTAGING_WEB_PREVIEW=false\nSTAGING_KEY_ENCRYPTION_KEY=' + c.randomBytes(32).toString('base64url') + '\n', {flag:'wx',mode:384})"
npm run start:staging -- --check
```

Entre em uma conta de teste, abra **Agente → Provedor de IA** e cadastre a chave de um projeto Gemini gratuito com faturamento desligado. O processo de homologação não recebe a chave global dos outros ambientes. O índice BYOK usa Gemini Embedding 2 em 768 dimensões. Se uma instalação legada tiver vetores de outro modelo, use a ação de reindexar em **Dados**.

Para o teste em site fictício, altere somente `STAGING_WEB_PREVIEW` para `true`, reinicie a homologação e habilite o canal em **Integrações**. Use `http://localhost:3220` ou outro site de teste em `http://localhost` com porta distinta, mantendo o proprietário conectado no mesmo navegador. O visitante usa um token específico para a conversa e ainda precisa da sessão autenticada do proprietário a cada requisição. Abra outra janela privada para confirmar que o widget não funciona para um visitante anônimo. A prévia é restrita a loopback. O canal externo público com Gemini permanece desativado.

### Reiniciar pelo CMD

Abra um CMD por ambiente na pasta do repositório e pare a instância correspondente com **Ctrl+C** antes de usar sua porta. Se ela estiver em segundo plano, use `netstat -ano -p TCP | findstr ":3220"` com a porta correspondente. Identifique o PID da linha em escuta e finalize apenas esse PID com `taskkill /PID PID_ENCONTRADO /F`. As três primeiras opções usam o `.next` de produção, que pode ser gerado com `npm run build` com essas três instâncias paradas. A homologação usa seu próprio build. Mantenha `DATABASE_URL` e `POSTGRES_URL` ausentes do `.env.local` de desenvolvimento ao usar os bancos locais abaixo. A homologação lê apenas a URL de banco prefixada com `STAGING_`.

```cmd
set "AI_MODE=gemini" & set "DATA_DIRECTORY=.data/contextai-gemini" & npm run start -- --hostname localhost --port 3215
set "AI_MODE=demo" & set "DATA_DIRECTORY=.data/contextai-consolidation-demo" & npm run start -- --hostname localhost --port 3216
set "AI_MODE=byok" & set "DATA_DIRECTORY=.data/contextai-consolidation-byok" & npm run start -- --hostname localhost --port 3219
npm run start:staging -- --build && npm run start:staging
```

**Data API desativada.** O SDK usa Supabase Auth para sessões e contas. A aplicação acessa dados por SQL através do pooler, com TLS e RLS no PostgreSQL. A Data API pode continuar desligada. A primeira operação de banco inicializa o schema da aplicação, a extensão `vector` e as políticas. Valide a migração, o recebimento dos códigos e o isolamento de duas contas contra o projeto de homologação. [Acesso direto ao banco](https://supabase.com/docs/guides/database/secure-data) · [Transaction pooler](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Supabase Auth

Os passos a seguir descrevem as variáveis internas da aplicação e a configuração para outras instalações. O comando local acima mapeia essas variáveis no processo de homologação.

1. Para validar a candidata, use um projeto Supabase Free separado da demonstração publicada. Em **Authentication → Sign In / Providers → Email**, habilite cadastro com e-mail e senha e ative **Confirm email**. Mantenha a instância em homologação até concluir os testes de entrega.
2. Em **Authentication → URL Configuration**, configure **Site URL** com a origem local em teste, por exemplo `http://localhost:3220`. Use a mesma origem sem barra final em `CONTEXTAI_AUTH_ORIGIN`. O modo local só aceita loopback. O modo hospedado tem opt-ins, HTTPS e uma configuração de homologação própria. [Public Beta](public-beta.md)
3. Em **Authentication → Email Templates**, inclua o código `{{ .Token }}` nos templates **Confirm signup** e **Reset password**. Peça ao destinatário que cole o código na aplicação. Para o ambiente de homologação, habilite a confirmação e valide que um código usado ou expirado é recusado.

   ```html
   <p>Seu código do ContextAI / Your ContextAI code</p>
   <p><strong>{{ .Token }}</strong></p>
   ```

4. Em **Project Settings → API Keys**, copie a publishable key e a secret key para `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SECRET_KEY` no ambiente do servidor. A secret key é usada na exclusão da conta e fica exclusivamente no servidor. Use `SUPABASE_URL` com a URL do projeto. Para a candidata local, edite o `.env.local` ignorado pelo Git. Nunca use o prefixo `NEXT_PUBLIC_` em segredos.
5. Para PostgreSQL nativo, abra **Connect → Transaction pooler** e configure `DATABASE_URL` na porta 6543 com TLS. A conexão precisa inicializar o schema `contextai` e poder criar ou assumir o papel `contextai_runtime`. Em homologação, verifique primeiro se a conexão usada pelo servidor pode executar essa migração. A configuração atual mantém `contextai` fora dos schemas expostos no Data API.
6. Ajuste `CONTEXTAI_AUTH_ENABLED=true` só na instância de homologação. Para desenvolvimento local com Supabase CLI, habilite `auth.email.enable_confirmations` e use o Mailpit local para copiar os códigos. Em projeto hospedado, o SMTP padrão envia apenas para membros do projeto e tem limite baixo. Para usuários externos, configure **Authentication → SMTP Settings** com um serviço e domínio já autorizados para envio, dentro de uma cota gratuita. Teste cadastro e recuperação com um endereço externo antes de abrir o cadastro. [Templates do Supabase](https://supabase.com/docs/guides/auth/auth-email-templates) · [SMTP e limites](https://supabase.com/docs/guides/auth/auth-smtp) · [Teste de fluxos](https://supabase.com/docs/guides/auth/testing-auth-flows)

### Revalidação manual da recuperação

1. Abra **Esqueceu a senha?** numa janela privada. Solicite um código para uma conta de teste já confirmada, aguarde o e-mail e digite o código mais recente. Confira que o reenvio só fica disponível quando o contador termina.
2. Insira a senha atual. A interface deve pedir uma senha diferente. Na mesma tela, use uma nova senha em até cinco minutos, sem solicitar outro e-mail. A tentativa deve retornar ao login. Confirme que a senha nova funciona e a antiga falha.
3. Repita com um código incorreto e, separadamente, deixe expirar os cinco minutos depois de verificar um código. O Supabase pode retornar `otp_expired` tanto para um código incorreto quanto para um vencido ou usado. O ContextAI distingue esse erro da expiração da sua própria autorização de recuperação.
4. Em **Configurações → Minha conta**, valide a alteração autenticada com a senha atual, logout, persistência do perfil e, em uma conta descartável, exclusão. Use uma segunda conta confirmada para validar isolamento de documentos e conversas.

O contador usa o intervalo local de 60 segundos e o cabeçalho `Retry-After` das respostas de limitação. Se **Authentication → Rate Limits** indicar um intervalo de envio maior, ajuste `CONTEXTAI_AUTH_EMAIL_COOLDOWN_SECONDS` para o mesmo valor e reinicie a homologação. As cotas do provedor e do SMTP também se aplicam. A verificação do OTP cria uma autorização de uso único de cinco minutos. A sessão do Supabase fica criptografada no banco e o navegador recebe somente a prova opaca em um cookie HttpOnly. [Limites do Supabase Auth](https://supabase.com/docs/guides/auth/rate-limits) · [Códigos de erro](https://supabase.com/docs/guides/auth/debugging/error-codes)

## Gemini

1. Mantenha `CONTEXTAI_ACCOUNT_BYOK=false` no ambiente público até validar autenticação, isolamento, migração e exclusão com duas contas de teste.
2. Na homologação, gere uma chave independente de 32 bytes aleatórios em base64url para `CONTEXTAI_KEY_ENCRYPTION_KEY`. Configure a variável como segredo exclusivo do servidor. Mudar essa chave invalida a leitura das credenciais existentes e exige recadastrá-las.
3. Use o arquivo de opt-in de homologação acima para ativar o BYOK. Use uma conta verificada, acesse **Agente**, selecione um modelo e insira a sua chave Gemini. Em **Dados**, importe uma política fictícia e valide uma resposta citada no **Playground**. Remova a chave e confirme que outra conta continua sem credencial e sem acesso ao documento.
4. Use um projeto Google AI Studio elegível ao plano gratuito, com faturamento desativado. A disponibilidade e as cotas variam por projeto. O usuário administra e revoga sua chave no Google. [Google AI Studio](https://aistudio.google.com/api-keys) · [Cotas da API](https://ai.google.dev/gemini-api/docs/rate-limits)

A demonstração publicada usa `PUBLIC_DEMO=true` e mantém contas e BYOK desativados. O modo privado usa somente a credencial do workspace. `GOOGLE_GENERATIVE_AI_API_KEY` existe para o modo Gemini local legado.

## Antes de abrir ao público

Execute o CI com PostgreSQL e pgvector nativos, verifique entrega de e-mails, teste o ciclo de sessão com HTTPS e valide acesso cruzado em homologação. Revise os limites de e-mail e o abuso de cadastro antes de permitir acesso externo. Confirme os cenários de exclusão, inclusive falha temporária do Supabase após o apagamento local. [Critérios da Public Beta](public-beta.md) · [Histórico da v1.0.0](release-v1.md)
