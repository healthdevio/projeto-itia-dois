# Task 22 — Serialização e emissão de eventos SSE

## Objetivo

Registrar a implementação do emissor dos eventos de mensagem do Chat Omnia. O contrato oficial permanece em [sse-events.md](sse-events.md); este documento descreve como o backend o valida e o transmite.

## Implementação

O `SseService` valida cada evento de mensagem com `validateSseEvent` antes da escrita no canal. A validação Zod normaliza o objeto para o formato do contrato, evitando que propriedades adicionais sejam serializadas.

A serialização do frame SSE continua sob responsabilidade de `SseResponseChannel`, implementado na infraestrutura de conexão. Ele escreve `event`, o payload JSON em `data` e a linha em branco final. O fluxo da Task 22 reutiliza essa infraestrutura sem recriar headers, heartbeat ou encerramento.

O envio de eventos de mensagem acontece pelo fluxo de `streamMessage`. A escrita genérica `writeEvent` bloqueia esses eventos e tipos não reconhecidos, para que não contornem validação e sequência.

## Eventos e sequência

Os nomes e payloads são os definidos no contrato:

| Evento              | Payload específico                           |
| ------------------- | -------------------------------------------- |
| `message.started`   | `state: "streaming"`                         |
| `message.delta`     | `delta` com o fragmento textual              |
| `message.completed` | `state: "success"`, `suggestions` e `config` |
| `message.error`     | `state: "error"` e mensagem segura           |

Todos incluem `request_id`, `conversation_id` e `message_id`. O fluxo permite somente início, zero ou mais atualizações e exatamente um evento terminal. Os identificadores recebidos nas atualizações e na conclusão devem coincidir com os do início. Depois de concluir ou falhar, o fluxo não aceita novos eventos.

Se a resposta do processamento vier com estado ou identificadores incompatíveis com uma conclusão válida, ela não é transmitida como `message.completed`; o fluxo tenta comunicar uma falha segura. Uma falha de escrita encerra o uso do canal.

## Segurança

- Eventos inválidos não são escritos no canal.
- Exceções internas não são copiadas para o payload de erro; o cliente recebe `Erro ao processar mensagem`.
- A escrita genérica não permite emissão direta de eventos `message.*`.
- Sem `conversation_id` resolvido, o backend não emite um evento de mensagem malformado. O erro de resolução permanece no backend, pois o contrato exige esse identificador inclusive em `message.error`.

Chamadas simultaneas na mesma conexao SSE sao processadas em FIFO por `connectionId`. Cada operacao revalida a conexao ao iniciar, e conexoes diferentes nao compartilham a fila. O `conversation_id` do request e validado sintaticamente, mas nao e confirmado como conversa ativa; por isso nao substitui o identificador autoritativo quando a resolucao falha.

## Arquivos relacionados

- [sse-events.md](sse-events.md): contrato oficial.
- `apps/chat-back/src/models/sse-events.ts`: tipos e schemas dos eventos.
- `apps/chat-back/src/services/sse/sse.service.ts`: validacao, correlacao, sequencia, fila e emissao.
- `apps/chat-back/src/services/sse-event-validator.service.ts`: validador integrado e logs seguros.
- `apps/chat-back/src/services/sse/channel.ts`: enquadramento e transporte SSE.
- `apps/chat-back/test/services/sse/sse.service.test.ts`: cobertura do emissor e integração com o canal.
- `apps/chat-back/test/models/sse-events-validation.test.ts`: validação dos payloads.

## Verificação

Verificações executadas no backend:

- Suíte completa Node: 288 testes passaram.
- Testes e2e: 1 teste passou.
- Typecheck, lint, build e `git diff --check`: passaram.

Os testes do emissor verificam sequência, múltiplos deltas, Unicode, quebra de linha, correlação, mensagem de erro sem detalhes internos e bloqueio de eventos de mensagem fora do fluxo validado.
