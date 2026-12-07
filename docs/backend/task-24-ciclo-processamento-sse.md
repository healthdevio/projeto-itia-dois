# Task 24 — Integração do SSE ao ciclo de processamento

## Objetivo e responsabilidades

A Task 24 conecta o controller SSE ao serviço de processamento e ao emissor já
existente. Ela reutiliza os contratos e o transporte descritos em
[sse-events.md](sse-events.md), [Task 22](task-22-sse-emissao.md) e
[Task 23](task-23-resposta-progressiva.md); não cria outro serializador ou
canal.

## Fluxo implementado

1. `SseController` valida o `ChatRequest` e verifica a propriedade da conexão.
2. `SseService` coordena a operação e aplica a fila FIFO por conexão existente.
3. `MessageProcessingService` resolve a conversa ativa e transita para
   `streaming`.
4. O processador chama o callback `onStarted` com o ID da conversa efetivamente
   selecionada. O SSE emite `message.started` depois dessa transição.
5. O callback `onDelta` encaminha cada fragmento ao `SseService`; o canal da
   Task 21 aguarda `drain` quando necessário.
6. O processador persiste a resposta e conclui o estado. O SSE transmite
   `message.completed` ou, em falha comunicável, `message.error`.

`request_id`, `conversation_id` e `message_id` são validados e mantidos iguais
nos eventos da operação. O serviço de processamento recebe um `AIProvider`
opcional como fronteira substituível em testes; a implementação concreta
continua escolhida pelo fluxo existente.

## Erros, cancelamento e limites

Falhas depois do início usam o evento de erro seguro do contrato. Se ainda não
existe um ID autoritativo de conversa, não há payload válido para emitir e o
erro permanece interno. A desconexão propaga `AbortSignal` para o processamento
e impede eventos posteriores no canal.

O modelo de conversa possui `idle`, `streaming`, `success` e `error`, sem estado
`cancelled`. Por isso, a persistência de cancelamento ainda usa o tratamento de
estado existente; um estado específico de cancelamento depende de evolução do
contrato de domínio.

`IAOrchestrator.processar` é uma operação de resposta completa/coordenação de
Knowledge; não define uma interface pública de fragmentos da Omnia IA. Os
deltas atualmente chegam pelo `AIProvider` do Chat Back. Esta integração não
comprova nem implementa a interface pública de streaming da Task 26.

## Testes e validação registrados

A integração foi coberta por teste que usa o `MessageProcessingService` real e
fronteiras controladas para repositórios, orquestrador e provider. A validação
registrada na branch da Task 24 foi: `npm test` (300 aprovados), `npm run
test:e2e` (1 aprovado), `npm run typecheck`, `npm run lint` e `npm run build`
aprovados. O lint conservou dois avisos preexistentes em testes de IA.
