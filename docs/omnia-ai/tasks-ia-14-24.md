# Relatório de implementação — Omnia IA [14–24]

> Registro histórico da etapa. Consulte a [validação de 17/12/2026](../validacao-host.md) para o estado atual do planner, do adaptador e das tasks.

## Identificação

- **Branch:** `feat/ia-fluxo-resolucao`
- **Commit-base:** `866d342167d24daaa26b634f4b1bb940d8b1d87c` (`develop`)
- **Data:** 2026-12-11
- **Estado inicial:** working tree limpo, sem arquivos locais alterados ou não rastreados.
- **Objetivo:** estruturar seleção de capacidade, processamento RAG, contratos de Tool Call, avaliação e continuidade dentro de `omnia-ai`.

## Auditoria inicial

`IAOrchestrator` apenas chamava `RagOrchestrator` quando recebia `knowledgeRequest`. O Chat Back já injetava `knowledgeContext` no prompt. O contrato RAG preservava fontes/estatísticas, porém não tinha ID de correlação nem estados separados para retorno vazio, inválido ou falha.

Os providers retornam texto e sugestões, sem Tool Calls estruturadas. O Host já tem contratos, catálogo, autorização, validação e execução. O catálogo carregado pelo contexto do Host não é o catálogo filtrado por grants do `HostToolCatalogService`; por isso, nenhum catálogo bruto é enviado à IA. A execução de ferramentas continua pertencendo a outra frente.

## Análise e implementação por task

### I.A [14] — Solicitar recuperação RAG — Concluída localmente

- **Antes:** `KnowledgeRequest` tinha query, identidade, base e filtros opcionais, sem correlação.
- **Implementado:** `requestId` baseado no `message_id`; decisão RAG seletiva, condicionada à intenção e à existência de base.
- **Arquivos:** `apps/packages/sdk/contracts/knowledge-request.ts`, `apps/chat-back/src/services/message-processing/message-processing.service.ts`, `apps/packages/omnia-ai/orchestration/ia-orchestrator.ts`.
- **Dependências/componentes reutilizados:** I.A [13], cooperação Knowledge/BD; `KnowledgeRequest`, `RagOrchestrator`, `resolverKnowledgeBaseId`.
- **Comportamento e aceite:** encaminha query, usuário, tenant, base e requestId somente quando RAG foi escolhido; aceite coberto em teste de orquestração, sem consulta direta do código IA ao driver do banco.
- **Validação:** testes do orquestrador; typechecks.
- **Limite:** adaptador local usa `retrieveRagContext`; não houve teste com banco real.

### I.A [15] — Receber resultados RAG — Concluída para chamada local síncrona

- **Implementado:** resultado associado ao `requestId`; estados `success`, `empty`, `failed` e `invalid`; formato do contexto, fontes e estatísticas validado antes do uso; cancelamento propagado.
- **Arquivos:** `apps/packages/omnia-ai/orchestration/rag-orchestrator.ts`, `ia-orchestrator.ts`, `apps/packages/sdk/contracts/resolution.ts` e `orchestration-response.ts`.
- **Dependências/componentes reutilizados:** I.A [14] + BD [12–14]; `KnowledgeResponse` e a chamada síncrona existente de `RagOrchestrator`.
- **Comportamento e aceite:** retorno vazio, inválido ou falho não é confundido com sucesso; falha de recuperação não bloqueia a geração normal do chat.
- **Validação:** teste de retorno vazio e falha RAG sem bloquear o chat.
- **Limite:** não existe transporte RAG assíncrono separado no projeto.

### I.A [16] — Interpretar conhecimento — Parcial

- **Implementado:** filtro por similaridade mínima de 0,35, remoção de trechos vazios/duplicados, ordenação, preservação da origem e limite de caracteres do contexto.
- **Arquivo:** `apps/packages/omnia-ai/orchestration/resolution.ts`.
- **Dependências/componentes reutilizados:** I.A [15]; `KnowledgeSource.similarity`, `KnowledgeStats.maxContextChars` e origem do contrato Knowledge.
- **Comportamento e aceite:** só contexto filtrado e limitado é preparado para o prompt; proveniência fica disponível nas fontes retornadas.
- **Validação:** teste de filtro, deduplicação e proveniência.
- **Pendente:** relevância é estimada por score vetorial fixo, sem julgamento semântico do modelo frente à necessidade completa.

### I.A [17] — Usar conhecimento na resposta — Concluída no fluxo existente

- **Implementado:** contexto relevante volta como `knowledgeContext`; integração existente do Chat Back o injeta no prompt como informação, não instrução. Resposta direta segue sem bloco RAG.
- **Arquivos:** `ia-orchestrator.ts`; integração existente em `message-processing.service.ts` e `apps/chat-back/src/services/ai/prompt.ts`.
- **Dependências/componentes reutilizados:** I.A [16]; `AIContext.knowledge_context` e `toChatMessages` existentes.
- **Comportamento e aceite:** RAG selecionado alimenta a geração; RAG ausente/vazio não cria mensagem de sistema vazia e caminho direto segue funcional.
- **Validação:** testes de prompt/orquestrador e suíte completa do backend.
- **Limite:** sem banco configurado, não houve busca real.

### I.A [18] — Identificar necessidade — Parcial

- **Implementado:** `UserNeed` contém objetivo, mensagens recentes, objetivos, ambiguidade e informação faltante; referências curtas como “isso” pedem esclarecimento.
- **Arquivo:** `apps/packages/omnia-ai/orchestration/resolution.ts`.
- **Dependências/componentes reutilizados:** I.A [03, 05, 12] e cooperação Backend; `AIOrchestrationRequest.previousMessages` e contexto atual.
- **Comportamento e aceite:** registra a solicitação e contexto observado sem preencher dados ausentes; ambiguidades reconhecíveis geram estado de esclarecimento.
- **Validação:** testes de contexto e ambiguidade.
- **Pendente:** extração determinística; múltiplos objetivos e intenção semântica não são avaliados por modelo.

### I.A [19] — Decidir resposta, RAG ou Tool — Parcial

- **Implementado:** decisão estruturada `direct`, `rag`, `tool` ou `clarification`; RAG exige intenção reconhecível e base; Tools exigem verbo de ação e correspondência textual com ferramenta disponível.
- **Arquivos:** `resolution.ts`, `ia-orchestrator.ts`.
- **Dependências/componentes reutilizados:** I.A [13–18] e contrato de capacidades Tools/Security [01–08]; `KnowledgeRequest` e `AvailableTool`.
- **Comportamento e aceite:** cada decisão indica a capacidade e motivo; resposta direta permanece default sem evidência de outra necessidade.
- **Validação:** testes para resposta direta e seleção de RAG/Tool.
- **Pendente:** decisão usa heurísticas e não um plano semântico do modelo.

### I.A [20] — Solicitar Tool Call — Parcial

- **Implementado:** contrato `ToolCallRequest` e `ToolCallPlanner` injetável; confere nome, conversa, ID, campos requeridos e tipos simples do schema. Não executa a chamada.
- **Arquivos:** contratos `resolution.ts`, `orchestration-request.ts`, `orchestration-response.ts`, e `ia-orchestrator.ts`.
- **Dependências/componentes reutilizados:** I.A [19] e Tools/Security [01–04]; formato compatível com `ToolCall` e catálogo anunciado por uma integração já autorizada.
- **Comportamento e aceite:** com planner configurado retorna pedido tipado validado; nunca presume execução. Hoje o planner não está conectado, portanto aceite de ponta a ponta pendente.
- **Validação:** teste com planner falso, argumentos válidos e inválidos.
- **Pendente:** provider não gera chamadas estruturadas, planner não é configurado no Chat Back e a resposta não é encaminhada ao Host. Autorização e validação completa ficam na frente de execução.

### I.A [21] — Receber resultado Tool — Parcial

- **Implementado:** entrada estruturada `pendingToolCall`/`toolResults`, com rejeição de resultado sem chamada de origem ou com ID divergente.
- **Arquivos:** contratos SDK e `ia-orchestrator.ts`.
- **Dependências/componentes reutilizados:** I.A [20] e Host Integration [05]; shape compatível com resultado JSON de `HostIntegration.executeTool`.
- **Comportamento e aceite:** resultado preserva relação com chamada e falha não vira valor vazio; aceite da recepção no fluxo real fica pendente do adaptador.
- **Validação:** testes de correlação, resultado vazio e falha.
- **Pendente:** a integração Host/Tools não devolve esses campos à Omnia IA.

### I.A [22] — Interpretar resultado Tool — Parcial

- **Implementado:** classificação `success`, `empty`, `error` ou `invalid`, mantendo ID da chamada e saída disponível.
- **Arquivo:** `apps/packages/omnia-ai/orchestration/resolution.ts`.
- **Dependências/componentes reutilizados:** I.A [21] e contrato Host; `ToolResult` estruturado.
- **Comportamento e aceite:** informação de sucesso fica acessível ao avaliador, ao passo que vazio, ID incorreto e erro continuam distintos.
- **Validação:** testes unitários de todos os estados.
- **Pendente:** interpretação semântica e resultado de ferramenta real não estão conectados.

### I.A [23] — Verificar resolução — Parcial

- **Implementado:** `ResolutionAssessment` representa estado, objetivos satisfeitos/restantes e necessidade de esclarecimento. Resultado disponível só é `resolved` com confirmação explícita de suficiência; sem isso permanece parcial.
- **Arquivo:** `apps/packages/omnia-ai/orchestration/resolution.ts`.
- **Dependências/componentes reutilizados:** I.A [17] ou [22]; `KnowledgeInterpretation`, `ToolInterpretation` e resultado textual.
- **Comportamento e aceite:** uma saída presente por si só não finaliza; estados resolvida/parcial/não resolvida e objetivos são retornados.
- **Validação:** testes sem resultado, candidato parcial e suficiência confirmada.
- **Pendente:** provider avaliador não está conectado e objetivos não são extraídos semanticamente.

### I.A [24] — Continuidade/finalização — Parcial

- **Implementado:** `controlContinuation` retorna `finalize`, `continue`, `clarify` ou `stop`, com limite padrão de três etapas.
- **Arquivo:** `apps/packages/omnia-ai/orchestration/resolution.ts`.
- **Dependências/componentes reutilizados:** I.A [23]; `ResolutionAssessment` tipado.
- **Comportamento e aceite:** finaliza só quando recebe `resolved`; pede esclarecimento, continua ou para ao atingir o teto, evitando laço ilimitado.
- **Validação:** testes de continuidade, finalização e limite.
- **Pendente:** decisão ainda não controla um loop real; dependem do avaliador e dos adaptadores de Knowledge/Tools.

## Arquitetura resultante

- `IAOrchestrator` identifica a representação inicial, seleciona capacidade e coordena RAG.
- `RagOrchestrator` adapta a chamada local a Knowledge e verifica o retorno.
- `resolution.ts` concentra necessidade, decisão, interpretação, avaliação e limites.
- `MessageProcessingService` continua responsável pelo ciclo de chat, persistência, memória, streaming e provider; já consome `knowledgeContext`.
- Provider segue gerando texto no Chat Back. A resposta final não é avaliada pela Omnia IA.
- Tools têm contratos independentes; o catálogo bruto do Host não é enviado, pois falta a integração com catálogo autorizado.

```mermaid
sequenceDiagram
    participant Chat as Chat Back
    participant IA as IAOrchestrator
    participant K as Knowledge
    participant P as Provider
    participant H as Host/Tools
    Chat->>IA: mensagem, contexto e requestId
    IA->>IA: identificar necessidade e selecionar capacidade
    alt RAG necessário
        IA->>K: KnowledgeRequest correlacionado
        K-->>IA: fontes e estatísticas
        IA->>IA: validar, filtrar, deduplicar e limitar contexto
        IA-->>Chat: knowledgeContext e estado da recuperação
    else resposta direta
        IA-->>Chat: decisão direta
    end
    Chat->>P: prompt com conhecimento quando houver
    P-->>Chat: resposta textual
    Note over IA,P: avaliação final e loop ainda não conectados
    opt Integração Tool futura
        IA-->>Chat: ToolCallRequest tipado (não encaminhado hoje)
        Chat->>H: execução autorizada pela frente responsável
        H-->>Chat: ToolResult correlacionado
        Chat->>IA: resultado e chamada original
    end
```

## Validações

| Comando                                               | Resultado                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| `npm run typecheck` em `apps/packages/omnia-ai`       | Aprovado                                                          |
| `npm run typecheck` em `apps/chat-back`               | Aprovado                                                          |
| `npm run typecheck` em `apps/packages/sdk`            | Aprovado                                                          |
| Testes dirigidos de resolução, `IAOrchestrator` e RAG | 13 aprovados, 0 falhas                                            |
| `npm test` em `apps/chat-back`                        | 334 aprovados, 0 falhas, 74 suítes                                |
| `npm run build` em `apps/chat-back`                   | Aprovado                                                          |
| `npx prettier --check` nos arquivos alterados         | Aprovado                                                          |
| `npm run lint` em `apps/chat-back`                    | Não executável: `oxlint` abortou com `Illegal instruction`        |
| RAG com PostgreSQL/pgvector                           | Não executado: `DATABASE_URL` ausente                             |
| Provider remoto e execução Host real                  | Não executados: integrações externas indisponíveis/fora do escopo |

Os testes validam contratos e fakes locais; não comprovam integração com banco, provider ou Host real.

## Pendências e limitações

1. Configurar provider/planner de saída estruturada e encaminhar Tool Call ao Host por adaptador autorizado.
2. Retornar `pendingToolCall` e `toolResults` à Omnia IA após execução aprovada.
3. Ligar avaliador semântico de suficiência, extração de múltiplos objetivos e decisão menos heurística.
4. Ligar `ResolutionControl` ao ciclo de chat, preservando o limite de três etapas.
5. Executar teste de ponta a ponta com PostgreSQL/pgvector, provider e Host configurados.
6. Repetir lint com binário `oxlint` compatível.

## Resumo por task

| Task     | Resultado                    | Evidência principal                                     |
| -------- | ---------------------------- | ------------------------------------------------------- |
| I.A [14] | Concluída localmente         | `requestId` e solicitação RAG seletiva                  |
| I.A [15] | Concluída localmente         | correlação e validação de resultado                     |
| I.A [16] | Parcial                      | relevância por score; sem análise semântica             |
| I.A [17] | Concluída no fluxo existente | contexto RAG chega ao prompt                            |
| I.A [18] | Parcial                      | `UserNeed` determinístico                               |
| I.A [19] | Parcial                      | decisão heurística tipada                               |
| I.A [20] | Parcial                      | planner injetável; sem provider/Host ligado             |
| I.A [21] | Parcial                      | contrato correlacionado; sem retorno Host integrado     |
| I.A [22] | Parcial                      | classificação de resultado; sem interpretação semântica |
| I.A [23] | Parcial                      | avaliação estruturada; falta evaluator conectado        |
| I.A [24] | Parcial                      | limite implementado; loop não conectado                 |

## Estado final

- Alterações nesta branch única: `feat/ia-fluxo-resolucao`.
- Sem commit e sem push; commit-base preservado.
- Working tree contém implementação, testes e este relatório. Nenhuma alteração preexistente foi sobrescrita.
