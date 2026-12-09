# Fonte de dados da Interface

## Seleção da fonte

`createChatDataSource()` escolhe a fonte usada pelos hooks e pelo envio:

- sem `VITE_API_BASE_URL`, usa `mockChatDataSource` com fixtures em memória;
- com `VITE_API_BASE_URL`, cria `RestChatDataSource` e usa `fetch` nas rotas
  `/api/...`.

O backend atual injeta a identidade anônima compartilhada. O adaptador não
envia token Bearer e o frontend não possui fluxo de login OIDC. Não há token
transmitido na URL.

## Arquivos

| Arquivo                                    | Papel                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| `src/types/chat-contracts.ts`              | Tipos de conversa, mensagens, request, response e eventos de mensagem SSE. |
| `src/transport/ChatDataSource.ts`          | Contrato usado pela aplicação para REST e streaming.                       |
| `src/transport/createChatDataSource.ts`    | Seleciona mock ou REST pela URL configurada.                               |
| `src/transport/mockChatDataSource.ts`      | Fixtures e sequência local de eventos para o modo mock.                    |
| `src/transport/rest/restChatDataSource.ts` | Chamadas REST, ciclo SSE, validação de eventos e correlação.               |
| `src/transport/sse/sse-parser.ts`          | Parser incremental de frames SSE em `ReadableStream`.                      |
| `src/hooks/useChatData.ts`                 | Carrega conversa, histórico e sugestões.                                   |
| `src/hooks/useNewConversation.ts`          | Coordena a rotação da conversa.                                            |

## Rotas REST

| Método | Rota                         | Uso                                             |
| ------ | ---------------------------- | ----------------------------------------------- |
| `GET`  | `/api/suggestions`           | Obtém sugestões.                                |
| `GET`  | `/api/conversations/current` | Obtém conversa ativa e histórico.               |
| `POST` | `/api/conversations/rotate`  | Inicia outra conversa.                          |
| `POST` | `/api/messages`              | Operação REST de mensagem, mantida no contrato. |

O adaptador desembrulha `{ success: true, data }`, trata envelopes inválidos
como erro e lê `X-Request-Id`.

## Fluxo SSE de geração

O endpoint usa duas requisições: o GET mantém o corpo SSE aberto e o POST
submete a mensagem para essa conexão.

```text
App
  └─ ChatDataSource.sendMessageStreaming
      ├─ GET /api/chat/stream
      ├─ lê connection.opened e connectionId
      ├─ POST /api/chat/stream/:connectionId/message
      ├─ lê message.started / message.delta / terminal
      └─ DELETE /api/chat/stream/:connectionId no encerramento
```

O parser acumula bytes até encontrar delimitadores SSE completos; um evento
pode atravessar vários blocos e um bloco pode conter vários eventos. A resposta
é reconstruída pela concatenação ordenada dos deltas e os IDs são comparados
com a solicitação ativa. O `AbortSignal` cancela leitura/envio e a aplicação
ignora callbacks de operações que já não são atuais.

O mock emite a mesma forma geral de eventos para desenvolvimento local, mas não
representa uma conexão real com o backend ou com a IA.

## Limites

- O endpoint backend usa identidade anônima compartilhada; autenticação de
  usuário ainda não está implementada.
- O contrato SSE não define cursor ou recuperação após desconexão. O frontend
  não reconecta nem reenvia automaticamente uma mensagem interrompida.
- O botão manual "Tentar novamente" cria outra mensagem com novos IDs. A UI
  avisa sobre duplicidade porque o backend persiste a mensagem recebida antes
  da geração.
- `message.completed` não contém o texto final; o consumidor depende de deltas.
  Um provider que não gere deltas pode concluir sem conteúdo reconstruível.
- A interface pública de streaming da Omnia IA ainda não está integrada no
  backend, conforme a pendência descrita em
  [Task 24](../backend/task-24-ciclo-processamento-sse.md).
- Feedback continua somente visual e o painel de histórico não seleciona nem
  reabre conversas.
- `npm test` usa `node:test` e o suporte de TypeScript do Node 26; não depende
  de `tsx`. Os testes SSE simulam a rede e rodam no CI. `tsconfig.test.json`
  acrescenta testes ao typecheck, enquanto build do Vite não inclui `test/`.
- Sugestões usam `GET /api/suggestions`; histórico de conversas anteriores vem
  do campo `history` em `GET /api/conversations/current`. Há recarga em falha;
  reabrir uma conversa antiga depende de uma rota backend ainda ausente.

Veja também [Task 25](../tasks-frontend/task-25.md),
[contrato SSE](../backend/sse-events.md) e
[App](App.md).
