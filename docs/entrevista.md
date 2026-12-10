# ContextAI em uma entrevista técnica

## Demonstração em três minutos

Abra o Inbox fictício e selecione uma resposta citada. Mostre o trecho e a página do PDF. Use o Playground para perguntar algo fora da base e mostrar a contingência. Envie uma conversa à fila humana, assuma o atendimento e responda. Mostre como a resposta aparece ao visitante no widget local. Explique quais ações afetam os indicadores e por que o Playground fica separado.

## Percurso no código

| Etapa | Onde começar | O que explicar |
| --- | --- | --- |
| Identidade e autorização | [auth.ts](../src/server/auth.ts), [accounts.ts](../src/server/accounts.ts), [db.ts](../src/server/db.ts) | O servidor verifica a identidade no Supabase. Resolve o workspace pela conta e usa um papel sem bypass de RLS. IDs recebidos do navegador nunca selecionam um workspace privado. |
| Importação e recuperação | [knowledge.ts](../src/server/knowledge.ts), [retrieval.ts](../src/server/retrieval.ts) | Extração limitada, passagens, embeddings de dimensão fixa, distância cosseno com pgvector e filtro por workspace e modelo. Trocar o modelo de embeddings exige reindexar. |
| Resposta e evidências | [conversation.ts](../src/server/conversation.ts), [answer.ts](../src/server/answer.ts), [http.ts](../src/server/http.ts) | Intenções simples não consomem Gemini. Perguntas factuais passam pela recuperação. O servidor aceita apenas referências válidas às fontes selecionadas e aplica contingência quando necessário. |
| BYOK | [credentials.ts](../src/server/credentials.ts), [store.ts](../src/server/store.ts) | AES-GCM vincula a credencial ao workspace. O backend usa a chave somente ao chamar o provedor. Cotas limitam consumo, e um lease controla operações concorrentes sem prender uma transação durante a chamada de rede. |
| Widget e atendimento | [web-channel.ts](../src/server/web-channel.ts), [store.ts](../src/server/store.ts) | Origem, sessão e escopo têm funções diferentes. O token limita a conversa. A prévia com Gemini também exige autenticação do proprietário. Quando há um operador, a conversa recebe mensagens sem disparar geração. |
| Validação | [evaluate.py](../scripts/evaluate.py), [CI](../.github/workflows/ci.yml), [resultados da v1.0.0](release-v1.md) | Separe avaliação extrativa, integração com Gemini, autorização no PostgreSQL e homologação manual de OTP e SMTP. |

## Perguntas para preparar

- Como investigar uma resposta com fonte incorreta? Separe relevância da recuperação, validade da citação, sustentação de cada afirmação e qualidade da contingência.
- Por que validar a sessão e também usar RLS? A associação entre usuário e workspace ocorre no servidor. O papel restrito reduz o impacto de erros na camada de acesso a dados.
- Como tratar falha e concorrência? Explique expiração do lease, liberação após erro, armazenamento transacional de mensagens e como o frontend distingue indisponibilidade, cota e credencial inválida.
- Como medir a lentidão? Compare o RTT do PostgreSQL, as viagens dentro de uma transação, a espera do provedor e o intervalo de sincronização. Explique por que a interface pode reagir imediatamente antes do término da persistência. [Medições](desempenho.md)
- O que falta para liberar o canal generativo? Discuta abuso distribuído, custo por workspace, identidade do visitante, revogação, observabilidade sem segredos e homologação com duas contas.

## Decisões para defender

- **Cobertura parcial.** Uma regra específica de pagamento descartava fatos recuperados. O contrato estruturado do Gemini separa fatos de lacunas. O servidor verifica citações e valores numéricos, persiste o texto fundamentado e só então aplica a política de encaminhamento. A validação de referência cabe no servidor. A avaliação de pertinência semântica exige casos reproduzíveis.
- **Sincronização.** Polling condicional reutiliza a autorização da API e mantém a demonstração independente de um serviço de eventos. Ao voltar ao Inbox ou reativar a aba, a fila consulta o servidor imediatamente e invalida versões antigas em cache. O intervalo continua limitando o quão rápido atualizações remotas são vistas. Compare Realtime, SSE e WebSocket com um baseline antes de mudar a arquitetura. [Medições e trade-offs](desempenho.md)
- **Publicação por capacidades.** A demonstração usa dados fictícios e respostas extrativas. A homologação privada comprova fluxos com Supabase real e Gemini 3.5 Flash-Lite. Cadastro e BYOK públicos exigem uma decisão separada de segurança, retenção e prevenção de abuso. [Roadmap](roadmap.md)
