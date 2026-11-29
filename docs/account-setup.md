# Configurar contas e BYOK

[README em português](../README.md) · [English README](../README.en.md)

## Supabase Auth

1. Para validar a candidata, use um projeto Supabase Free separado da demonstração publicada. Em **Authentication → Sign In / Providers → Email**, habilite cadastro com e-mail e senha e ative **Confirm email**. Mantenha a instância em homologação até concluir os testes de entrega.
2. Em **Authentication → URL Configuration**, configure **Site URL** com a origem em teste. Exemplos são `http://localhost:3000` e `https://preview.example.com`. Use a mesma origem sem barra final em `CONTEXTAI_AUTH_ORIGIN`. A aplicação verifica o host e o cabeçalho Origin, quando presente.
3. Em **Authentication → Email Templates**, inclua o código `{{ .Token }}` nos templates **Confirm signup** e **Reset password**. Peça ao destinatário que cole o código na aplicação. Para o ambiente de homologação, habilite a confirmação e valide que um código usado ou expirado é recusado.

   ```html
   <p>Seu código do ContextAI / Your ContextAI code</p>
   <p><strong>{{ .Token }}</strong></p>
   ```

4. Em **Project Settings → API Keys**, copie a publishable key e a secret key para `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_SECRET_KEY` no ambiente do servidor. A secret key é usada na exclusão da conta e fica exclusivamente no servidor. Use `SUPABASE_URL` com a URL do projeto. Para a candidata local, edite o `.env.local` ignorado pelo Git. Nunca use o prefixo `NEXT_PUBLIC_` em segredos.
5. Para PostgreSQL nativo, abra **Connect → Transaction pooler** e configure `DATABASE_URL` na porta 6543 com TLS. A conexão precisa inicializar o schema `contextai` e poder criar ou assumir o papel `contextai_runtime`. Em homologação, verifique primeiro se a conexão usada pelo servidor pode executar essa migração. A configuração atual mantém `contextai` fora dos schemas expostos no Data API.
6. Ajuste `CONTEXTAI_AUTH_ENABLED=true` só na instância de homologação. Para desenvolvimento local com Supabase CLI, habilite `auth.email.enable_confirmations` e use o Mailpit local para copiar os códigos. Em projeto hospedado, o SMTP padrão envia apenas para membros do projeto e tem limite baixo. Para usuários externos, configure **Authentication → SMTP Settings** com um serviço e domínio já autorizados para envio, dentro de uma cota gratuita. Teste cadastro e recuperação com um endereço externo antes de abrir o cadastro. [Templates do Supabase](https://supabase.com/docs/guides/auth/auth-email-templates) · [SMTP e limites](https://supabase.com/docs/guides/auth/auth-smtp) · [Teste de fluxos](https://supabase.com/docs/guides/auth/testing-auth-flows)

## Gemini

1. Mantenha `CONTEXTAI_ACCOUNT_BYOK=false` no ambiente público até validar autenticação, isolamento, migração e exclusão com duas contas de teste.
2. Na homologação, gere uma chave independente de 32 bytes aleatórios em base64url para `CONTEXTAI_KEY_ENCRYPTION_KEY`. Configure a variável como segredo exclusivo do servidor. Mudar essa chave invalida a leitura das credenciais existentes e exige recadastrá-las.
3. Configure `CONTEXTAI_ACCOUNT_BYOK=true` na instância de homologação. Use uma conta verificada, acesse **Agente**, selecione um modelo e insira a sua chave Gemini. Em **Dados**, importe uma política fictícia e valide uma resposta citada no **Playground**. Remova a chave e confirme que outra conta continua sem credencial e sem acesso ao documento.
4. Use um projeto Google AI Studio elegível ao plano gratuito, com faturamento desativado. A disponibilidade e as cotas variam por projeto. O usuário administra e revoga sua chave no Google. [Google AI Studio](https://aistudio.google.com/api-keys) · [Cotas da API](https://ai.google.dev/gemini-api/docs/rate-limits)

Para Vercel, configure os valores na seção **Project Settings → Environment Variables** do ambiente de homologação. A demonstração publicada continua em `PUBLIC_DEMO=true`, com contas e BYOK desativados. Uma instância pública de contas exige uma origem HTTPS canônica e PostgreSQL nativo. O modo privado nunca usa `GOOGLE_GENERATIVE_AI_API_KEY`. Essa variável existe apenas para o modo Gemini local legado.

## Antes de abrir ao público

Execute o CI com PostgreSQL e pgvector nativos, verifique entrega de e-mails, teste o ciclo de sessão com HTTPS e valide acesso cruzado em homologação. Revise os limites de e-mail e o abuso de cadastro antes de permitir acesso externo. Confirme os cenários de exclusão, inclusive falha temporária do Supabase após o apagamento local. O runbook da release registra os critérios completos. [Candidata v1.0.0](release-v1.md)
