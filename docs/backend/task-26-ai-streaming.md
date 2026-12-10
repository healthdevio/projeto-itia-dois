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
  da geração e grava a resposta do assistente após o resultado final e as
  sugestões. Em erro/cancelamento, a mensagem do usuário permanece, sem
  resposta persistida; os serviços atuais controlam a transição para `error`.
- Os testes existentes usam provider/fetch simulados e chaves fictícias; não
  fazem chamada real à API. Nenhuma chamada NVIDIA real foi feita nesta task.
- Divergência de docs/código adicional: task 23 dizia que Echo não emitia
  deltas. Esta task agora implementa isso. O fluxo SSE existente já consumia
  `onDelta`; a integração atual usa `streamAI` dentro de `processMessage` sem
  mudar sua assinatura ou alterar controllers/endpoints.

## Alteração e escopo remanescente

Foi exposto `streamAI` como iterador tipado e pull-based. `echo` gera fragmentos
por pontos de código Unicode; NVIDIA lê SSE incremental com `TextDecoder`,
validando payload, `[DONE]`, timeout ocioso e limite de caracteres. O fluxo
completo `sendToAI` não teve assinatura alterada. Quando `processMessage`
recebe callback, consome `streamAI` e encaminha os deltas para a integração SSE
existente; sem callback, REST continua na geração completa. O `ProviderRouter`
permanece no fluxo. A ordem dos argumentos de sugestão também foi corrigida.

O fluxo SSE já existente continua cuidando do transporte e estado. A resposta
é persistida uma vez após `done`; a mensagem do usuário permanece em caso de
cancelamento, conforme a política atual. O contrato está em
[AIStreaming.md](AIStreaming.md).

## Validação

- Branch atualizada por rebase sobre `origin/develop` em `933471e9` (contém
  `c96783a5`); rebase sem conflitos textuais.
- Baseline antes da implementação: `npm test` — 316 testes, 72 suítes.
- Após rebase e correções: `npm test` — 325 testes, 73 suítes aprovadas;
  `npm run typecheck`, `npm run lint`, `npm run test:e2e` (1 teste),
  `npm run build`, `npm run format:check` e `git diff --check` passaram. Lint
  reporta sete avisos em testes existentes; o comando retorna sucesso.
- API real da NVIDIA: não validada. O teste manual opcional está em
  [AIStreaming.md](AIStreaming.md) e deve ser executado localmente com opt-in.
