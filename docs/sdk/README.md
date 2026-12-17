# SDK de integração do Chat Omnia

O pacote [`@projeto-chat-omnia/sdk`](../../apps/packages/sdk/README.md), em
`apps/packages/sdk`, reúne as interfaces públicas para aplicações consumidoras
do Chat Omnia (**Client**) e para sistemas que implementam a integração com o
**Host**. Esta página registra o que a Task SDK 01 entregou no repositório; o
README do pacote contém exemplos completos de uso.

## Estrutura e compatibilidade

- Há um único pacote, com imports independentes `@projeto-chat-omnia/sdk/client`
  e `@projeto-chat-omnia/sdk/host`. A raiz reexporta ambos por conveniência.
- O pacote é ESM, requer Node.js 18 ou superior e não adiciona dependências de
  runtime.
- As declarações TypeScript são geradas pelo build e fazem parte do tarball.
- O SDK mantém seus tipos REST, SSE e Host. Os testes de conformidade comparam
  esses tipos com os modelos implementados no backend sem importar o backend no
  build de produção do SDK.
- O pacote está na versão `0.0.1` e segue SemVer independente das versões do
  backend. A versão do contrato Host definida pelo backend (`1.0.0`) não é
  sincronizada nem negociada pelo SDK.

## Client

`ChatOmniaClient` mantém o cliente REST existente e expõe:

| Método                   | Rota                             |
| ------------------------ | -------------------------------- |
| `getCurrentConversation` | `GET /api/conversations/current` |
| `getActiveConversation`  | `GET /api/conversations/active`  |
| `startNewConversation`   | `POST /api/conversations/rotate` |
| `sendMessage`            | `POST /api/messages`             |

As operações desembrulham o envelope `{ success, data, error? }`, aceitam
`AbortSignal` e rejeitam com `ChatOmniaError` em erros HTTP, transporte,
resposta inválida ou cancelamento.

O método `streamMessage` usa o ciclo SSE existente: abre
`GET /api/chat/stream`, envia a mensagem em
`POST /api/chat/stream/:connectionId/message` e tenta fechar a conexão com
`DELETE /api/chat/stream/:connectionId`. Eventos de mensagem são expostos em
`onEvent`; fragmentos `message.delta` são concatenados no resultado final.
O SDK verifica abertura, confirmação, correlação, ordem e campos principais dos
eventos. Não implementa replay, retomada, reconexão automática ou retry.

## Host

O entry point Host exporta os tipos correspondentes ao contrato do backend:
`HostPrincipal`, `HostContextRequest`, `HostConversationContext`,
`HostToolExecutionRequest`, `HostToolOutput`, códigos de erro e `AbortSignal`.
`defineHostAdapter` verifica a presença de `loadConversationContext` e
`executeTool`, preservando a tipagem concreta do adaptador.

Esse módulo fornece contratos e tipagem para quem implementa um Host. Não
implementa transporte, autenticação, autorização ou execução de ferramentas.
No backend, o fluxo REST/SSE já transporta o resultado limitado e correlacionado
de volta ao orquestrador e ao provider quando recebe uma ToolCall. A geração
padrão ainda não produz ToolCalls (I.A. [20] pendente), e o adaptador Host de
produção não está configurado; portanto, a integração real ponta a ponta ainda
depende dessas etapas.

## Verificação registrada

Na branch `feat/sdk-integracao-01`, a entrega do SDK foi registrada no commit
`b04a7dc` (`feat(sdk): add modular client and host entry points`). A validação
local executada foi:

- `npm run typecheck` e build TypeScript;
- `npm test`: 15 testes, incluindo Client, Host, SSE e consumidor externo;
- conformidade de tipos REST, SSE e Host com os modelos do backend;
- empacotamento e instalação do tarball num projeto temporário, verificação dos
  imports e compilação das declarações TypeScript;
- Oxlint, Prettier e `git diff --check`.

Os testes não chamaram API real ou serviço externo de IA. O contrato SSE e o
empacotamento foram validados localmente; streaming progressivo com um provider
real e uso de um adaptador Host real continuam fora do que esta entrega
comprovou.

## Referências

- [README do pacote e exemplos de consumo](../../apps/packages/sdk/README.md)
- [Contratos e comportamento do backend](../backend/README.md)
- [Contrato Host do backend](../backend/HostIntegration.md)
- [Eventos SSE do backend](../backend/sse-events.md)
- [Fluxo SSE do backend](../backend/task-24-ciclo-processamento-sse.md)
