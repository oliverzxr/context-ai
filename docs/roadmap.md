# Roadmap do ContextAI

[Português](#convenções) · [English summary](#english-summary) · [Critérios da v1.0](release-v1.md) · [Public Beta](public-beta.md)

## Convenções

P0 indica um pré-requisito de segurança para abrir recursos privados ao público. P1 indica melhoria prioritária depois do lançamento da demonstração. P2 indica evolução condicionada a uso, dados e capacidade de manutenção. Os marcos representam ordem de trabalho. A complexidade é uma estimativa relativa e pode mudar após a primeira verificação técnica.

A v1.0 mantém demonstração extrativa, importação de documentos, citações, atendimento humano, Insights e API documentada. Supabase Auth, Gemini BYOK e widget generativo foram homologados em ambiente privado. A importação já detecta duplicatas exatas por digest, a reindexação já existe e o widget já tem saudação e tema básicos. O roadmap amplia essas capacidades e mantém os recursos restritos atrás das respectivas condições de liberação.

## Marcos e critérios de aceitação

| Marco | Prioridade · complexidade | Entrega planejada | Dependências | Impacto e critério de aceitação |
| --- | --- | --- | --- | --- |
| Segurança para abertura | P0 · alta | Homologação HTTPS com duas contas, revisão de dependências, autorização direta, proteção contra abuso e limites por sessão, canal e workspace. | Prévia isolada, contas e chaves descartáveis, política de dados. | Cadastro, BYOK e canal generativo têm decisões de liberação independentes. Testes verificam acesso cruzado, revogação, exclusão e limites sob concorrência. |
| Privacidade e operação | P0 · alta | Política de privacidade, exclusão e retenção, logs estruturados sem segredos, alertas de saúde, monitoramento de falhas, backup e recuperação. | Inventário de dados e responsabilidades dos provedores. | Operador pode investigar falhas sem acessar segredos. Recuperação é ensaiada em ambiente descartável, com tempos e perdas aceitáveis documentados. |
| Comunicação de baixa latência | P1 · alta | Comparar SSE, WebSocket e Supabase Realtime. Medir latência e perda de eventos. Adicionar notificações, digitação e, conforme necessidade, entrega e leitura. | Baseline de polling, autorização de eventos, revogação e observabilidade. | Protótipo demonstra ganho medido sob reconexão e concorrência. Evento de entrega ou leitura exige confirmação correspondente do cliente. |
| Biblioteca de documentos | P1 · média | Pastas, criação e exclusão segura, renomeação, movimentação individual e em lote, filtros, busca, ordenação e visualização das etapas de indexação. | Migração compatível com documentos existentes, RLS e política de exclusão. | Exclusão de pasta preserva documentos por padrão. A busca e as movimentações respeitam o workspace. O RAG mantém acesso às fontes válidas independentemente da pasta. |
| Qualidade do RAG | P1 · alta | Avaliação de consultas com múltiplas fontes, recuperação híbrida, reranking e testes adicionais contra instruções maliciosas. Medir latência, custo, tokens e lacunas recorrentes. | Corpus versionado, critérios de evidência e instrumentação sem dados sensíveis. | Comparar recuperação e geração separadamente com um baseline reproduzível. Relatar ganhos, regressões e custo antes de trocar a estratégia padrão. |
| Métricas operacionais | P1 · média | Primeira resposta, resolução, taxa de transferência, resolução automatizada, filtros de data e distribuição por período. | Definições de eventos e semântica de tempos, volume suficiente para comparação. | Cada indicador é rastreável aos eventos e ao recorte de data. Campos indisponíveis aparecem como tal. |
| Satisfação e identidade | P2 · média | CSAT de 1 a 5, comentário opcional, Insights de satisfação, mensagens de encerramento e horários de atendimento. | Estados de encerramento, decisão de retenção, identidade da sessão. | Uma avaliação por atendimento encerrado, sem expor dados do visitante, com amostra e período visíveis em Insights. |
| Identidade visual | P2 · média | Foto de perfil, avatar do agente, logotipo do workspace, temas do widget e prévias de saudação e encerramento. | Armazenamento privado, validação do formato, cotas, políticas de acesso e exclusão de arquivos órfãos. | Isolamento e remoção passam em teste entre contas. A prévia reflete o que o visitante efetivamente recebe. |
| Gestão do atendimento | P2 · alta | Etiquetas, prioridades, atribuição, notas internas, respostas rápidas, convites, papéis e auditoria de ações. | Modelo de equipe e matriz de permissões. | A autorização é aplicada no servidor e nas consultas. Notas e ações internas ficam fora da API do visitante. |
| Evolução da ingestão | P2 · alta | Atualização de documentos e reindexação incremental, metadados, versões, histórico, duplicatas aproximadas e sugestões de melhoria de conteúdo. | Biblioteca organizada, avaliação de RAG, política de retenção. | Uma atualização só substitui o índice após validar a nova versão. Passagens citadas no histórico permanecem consultáveis. |
| Plataforma e exportação | P2 · alta | Evoluir o contrato HTTP documentado, exportar relatórios, publicar webhooks assinados e avaliar integrações externas e canais como WhatsApp e Telegram. | Escopos de acesso, auditoria, privacidade e documentação versionada. | Exportação respeita escopo e filtros. Webhooks têm assinatura e repetição idempotente. Cada canal exige decisão de custo, segurança e política externa. |
| Provedores e configuração | P2 · alta | Ampliar opções do agente, testar novos modelos e provedores e avaliar fallback entre modelos. | Avaliação sistemática, consentimento e limites por credencial, estratégia de embeddings. | Cada modelo tem matriz de compatibilidade e avaliação comparável. Encaminhamento a outro provedor depende de autorização e orçamento explícitos. |

## v1.1 Public Beta

A candidata implementa Auth hospedado com uma origem HTTPS explícita, cadastro suspensível com teto atômico, cotas de e-mail e entrada separada para a demonstração. Reaproveita o BYOK e os workspaces individuais. CI e prévia HTTPS protegida foram validados, com cadastro fechado. A homologação ainda exige SMTP externo validado, duas contas e dois projetos Gemini independentes, além de verificação de sessão, isolamento e exclusão. A abertura do widget generativo fica para uma decisão posterior. [Runbook e critérios de publicação](public-beta.md)

## English summary

P0 covers HTTPS security, tenant isolation, credential handling, abuse limits, data lifecycle and operational recovery. Each gated capability has its own release decision. P1 covers measured sync improvements, document organization, repeatable RAG evaluation and event-backed support analytics. P2 covers satisfaction surveys, identity assets, team workflows, incremental indexing, reports, signed webhooks and additional channels or model providers. Dependencies, relative complexity and acceptance criteria for each milestone are listed above.

The v1.1 candidate adds opt-in HTTPS Auth, a pause and atomic enrollment cap, email budgets and separate demo entry. Release depends on validated external SMTP and an isolated HTTPS test with two accounts and two independent Gemini projects. [Pilot runbook](public-beta.md)
