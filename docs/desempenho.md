# Desempenho e sincronização

## Diagnóstico reproduzido

O PostgreSQL de homologação foi acessado pelo Transaction pooler com TLS verificado. Em uma conexão aquecida, oito `SELECT 1` levaram 156 ms cada na medição inicial. O custo predominante dessa consulta trivial vem da ida e volta ao banco.

Uma segunda rodada alternou oito execuções do escopo antigo e oito do novo na mesma conexão. Cada amostra abriu a transação, assumiu o papel restrito, configurou o workspace, verificou papel e escopo com uma consulta curta e reverteu a transação. A mediana caiu de **753 ms para 602 ms**, redução de 20%. Essa amostra mede a preparação e o encerramento da transação com uma consulta. A latência de uma página inteira inclui autenticação, outras consultas e a rede do navegador.

| Etapa | Antes | Depois |
| --- | --- | --- |
| Preparar o papel e o workspace | Duas instruções SQL | Uma instrução parametrizada. O papel e o escopo continuam locais à transação. |
| Resolver workspace autenticado existente | Transação com lock e duas leituras | Uma leitura. O lock continua no provisionamento e na exclusão. |
| Carregar conversa | Consultas separadas para resumo, mensagens e eventos | Uma leitura com subconsultas indexadas. |
| Sincronizar fila com conversa web selecionada | Duas requisições a cada 6 s | Uma requisição a cada 2,5 s quando a aba está visível. Sem conversa web selecionada, 4 s. Reenvia mensagens e eventos após alteração. |
| Sincronizar widget visível | Histórico a cada 5 s | Versão condicional a cada 3,2 s, com HTTP 204 para histórico igual. A consulta usa a autorização e as mesmas cotas. Conversas encerradas consultam com intervalo maior. |
| Registrar mensagem durante atendimento humano | Leitura de histórico e da configuração do agente antes de adicionar a mensagem | A mensagem é persistida sem carregar contexto de geração. |

O Inbox guarda até 12 conversas em memória por montagem do aplicativo. A versão da fila invalida o conteúdo antigo. Respostas fora de ordem são descartadas. Mudanças de status e mensagens humanas aparecem antes da confirmação do servidor, com reconciliação ou restauração após o resultado. Solicitações de mensagem têm UUID persistido por conversa para uma repetição segura.

Na homologação do mantenedor, as três consultas de RAG levaram 4,42 a 4,64 s, e mensagens humanas e encerramento chegaram ao widget em aproximadamente 4 a 6 s. Uma primeira conversa só apareceu após recarregar o Inbox. O teste de regressão suprimiu o próximo tick e reproduziu a ausência de consulta imediata ao entrar no Inbox. Agora a fila revalida ao entrar ou retomar após uma operação, e foco ou visibilidade atualizam o snapshot. Um retorno durante uma consulta ativa agenda uma revalidação adicional. Os intervalos do polling continuam os mesmos. Uma nova amostra em staging ainda é necessária para comparar latência de ponta a ponta.

## Comparação HTTP local

Medianas de oito amostras após aquecimento, antes e depois, no mesmo computador e com Auth simulado e banco em memória. Cada rodada usou o mesmo histórico fictício. Os números representam a resposta HTTP, sem renderização nem rede do Supabase.

| Operação | Antes | Depois |
| --- | ---: | ---: |
| Abrir conversa | 9 ms | 5 ms |
| Ler histórico completo no widget | 11,5 ms | 7 ms |
| Ler fila | 5 ms | 4 ms |
| Ler fila e verificar a conversa selecionada em uma requisição | — | 4 ms |
| Conferir histórico inalterado no widget | — | 4,5 ms |

Em uma execução separada com Gemini real, a geração no widget levou 2,88 s de 3,32 s totais. No Playground, levou 24,86 s de 25,27 s. São amostras individuais com perguntas diferentes. A variação observada vem principalmente da geração, e as amostras ainda não permitem estimar percentis ou ganho de latência do provedor.

## Escolha da sincronização

A candidata usa consultas curtas e condicionais com a autorização existente no servidor. Isso mantém a experiência de demonstração independente do Supabase e evita expor um canal de eventos para visitantes anônimos. Supabase Broadcast privado exigiria definir tópicos e políticas RLS específicas para operador e visitante, além de testar revogação e limites de conexões. SSE reduziria parte da espera, mas adicionaria reconexões, fan-out e duração contínua de funções no ambiente serverless. [Autorização de Realtime no Supabase](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes) · [Streaming de funções na Vercel](https://vercel.com/docs/functions/streaming-functions)

Os cabeçalhos `Server-Timing` em staging ajudam a separar espera por conexão, SQL, Auth, extração, embeddings, recuperação, geração e persistência. Eles registram duração e quantidade de chamadas. Em NDJSON de streaming, o cabeçalho mede o trabalho até abrir a resposta. A conclusão ocorre depois do envio dos cabeçalhos. Os tempos acumulados de fases aninhadas podem se sobrepor.
