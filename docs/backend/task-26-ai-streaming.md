# Task 26 — Streaming de respostas na Omnia IA

## Levantamento (Passo 0)

- I.A [04–05]: não foram encontrados documentos ou commits com essa marcação
  literal em `origin/develop`; funcionalmente, as dependências requeridas estão
  presentes. A branch de base contém os providers `echo` e NVIDIA compatível
  com OpenAI, o contrato `AIProvider`, a entrada `sendToAI` e o pacote
  `omnia-ai` para contexto/RAG. A Omnia IA (`IAOrchestrator.processar`)
  recupera contexto e não gera o texto principal.
- Contrato prévio: `AIProvider.respond(AIProviderRequest)` recebe mensagem,
  contexto, configuração, tenant, callback opcional `onDelta` e `signal`, e
  retorna `Promise<AIProviderResponse>` com resposta completa e sugestões.
  `AIError` traz `code`, `retryable` e status opcional. O roteador evita
  fallback depois de entregar qualquer delta.
- NVIDIA é chamada com `fetch` para `/chat/completions`, JSON no padrão OpenAI,
  `stream: true` quando `onDelta` é informado, `stream: false` na geração
  completa sem callback. O stream usa eventos `data:`, conteúdo em
  `choices[0].delta.content`, `finish_reason`, usage opcional e `[DONE]`.
  A referência oficial consultada confirma os eventos SSE e `[DONE]`:
  [API reference NVIDIA Nemotron](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/apireference).
- `NVIDIA_TIMEOUT_MS` é o teto total; `NVIDIA_MAX_TOKENS` limita a geração.
  Sugestões usam segunda chamada não streaming; falha não derruba a resposta.
  `AI_NO_SUGGESTIONS` desativa sugestões. `AI_IGNORE_CONFIG=1` constava na
  documentação, mas não era aplicado por `toChatMessages`; foi conectado ao
  código nesta task para alinhar comportamento e documentação.
- `MessageProcessingService.processMessage` grava a mensagem do usuário antes
  da geração e grava a resposta do assistente após `sendToAI` retornar resposta
  completa e sugestões. Em erro/cancelamento, a mensagem do usuário permanece,
  sem resposta persistida; o estado pode ir para `error`.
- Os testes existentes usam provider/fetch simulados e chaves fictícias; não
  fazem chamada real à API. Nenhuma chamada NVIDIA real foi feita nesta task.
- Divergência de docs/código adicional: documentos das tasks 23–24 descrevem
  callback progressivo no processamento, mas não havia contrato público
  independente de transporte. Esta task adiciona `streamAI` sem modificar
  controllers, endpoints, SSE ou `processMessage`.

## Alteração e escopo remanescente

Foi exposto `streamAI` como iterador tipado e pull-based. `echo` gera fragmentos
por pontos de código Unicode; NVIDIA lê SSE incremental com `TextDecoder`,
validando payload, `[DONE]`, timeout ocioso e limite de caracteres. O fluxo
completo `sendToAI` não teve assinatura alterada. O contrato e o uso pelo
Back-end estão em [AIStreaming.md](AIStreaming.md).

Não foi implementada contraparte em `MessageProcessingService`, transporte
SSE, emissão de eventos, estado da conexão ou persistência progressiva. Esses
itens devem ser compostos na task do Back-end; persistir somente após `done`
mantém uma resposta final única, e a política para mensagem do usuário em caso
de cancelamento continua sendo a atual.

## Validação

Registrar aqui os resultados efetivamente executados antes do commit:

- Baseline em `origin/develop`: `npm test` — 316 testes, 72 suítes aprovadas.
- Resultado final: `npm test` — 325 testes, 73 suítes aprovadas (baseline
  316/72); `npm run typecheck`, `npm run lint`, `npm run test:e2e` (1 teste),
  `npm run build`, `npm run format:check` e `git diff --check` passaram. Lint
  mantém cinco avisos preexistentes em outros testes; nenhum aviso está nos
  arquivos de produção ou no novo teste de contrato.
- API real da NVIDIA: não validada. O teste manual opcional está em
  [AIStreaming.md](AIStreaming.md) e deve ser executado localmente com opt-in.
