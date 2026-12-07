# Task 25 — Integração da interface Chat Omnia ao SSE

## Fluxo HTTP utilizado

O adaptador REST abre `GET /api/chat/stream` com `Accept: text/event-stream` e
`X-Request-Id`. O primeiro evento `connection.opened` fornece `connectionId`
(camelCase). Em seguida, o adaptador envia `POST
/api/chat/stream/:connectionId/message` com o `ChatRequest` JSON. O POST retorna
`202`; os eventos de processamento chegam pelo corpo do GET. Ao receber um
terminal ou encerrar por erro/cancelamento, o cliente aborta a leitura e tenta
fechar o canal por `DELETE /api/chat/stream/:connectionId`.

O backend desta versão usa a identidade compartilhada `anonymous`; o cliente
não envia Bearer token porque não existe login ativo no produto atual. Nenhum
token é transportado na URL. Se a autenticação mudar, os cabeçalhos deverão ser
integrados à abstração de fetch existente antes de habilitá-la no cliente.

## Parser e contrato

`src/transport/sse/sse-parser.ts` lê o `ReadableStream` incrementalmente,
decodifica UTF-8 e separa frames sem supor que um bloco equivale a um evento.
Aceita delimitadores LF/CRLF, comentários de heartbeat e múltiplos eventos por
bloco. Campos `data` repetidos são combinados conforme SSE; frames incompletos
no fim não são despachados.

O adaptador valida o payload recebido e a correlação com `request_id` e
`message_id`, fixa `conversation_id` no evento inicial e verifica a sequência
início → deltas → terminal. Os nomes e payloads são os documentados em
[sse-events.md](../backend/sse-events.md). A resposta final é reconstruída pela
concatenação ordenada de `message.delta`, pois `message.completed` traz estado,
sugestões e configuração, mas não repete o texto da resposta.

## Interface e compatibilidade REST

`App.tsx` adiciona a mensagem do usuário e uma única mensagem provisória da
Omnia. Cada delta atualiza essa mensagem por seu ID estável. O estado existente
`streaming` controla o indicador e bloqueia envio normal; conclusão atualiza
sugestões/conversa e erro mantém o conteúdo parcial com feedback genérico. O
envio REST `POST /api/messages` continua disponível no `ChatDataSource`; o fluxo
de geração do App usa `sendMessageStreaming` quando selecionado o adaptador
REST.

Sem `VITE_API_BASE_URL`, o `mockChatDataSource` emite eventos locais para
preservar a experiência do mock. Isso não representa uma chamada real à IA.

## Cancelamento, desconexão e limitações

O `AbortSignal` é aplicado ao GET e ao POST. O App aborta uma operação anterior
ao iniciar outra, ao começar nova conversa ou ao desmontar. O adaptador tenta
fechar o canal com uma requisição DELETE independente do sinal já cancelado. Se
a leitura terminar sem `message.completed`, se a correlação falhar ou se houver
erro de transporte, o App sai do estado de geração e apresenta seu feedback de
erro existente. Não há retomada automática; o contrato não define cursor nem
reconexão segura.

A rota SSE está disponível no backend, mas a Task 24 não integrou uma interface
pública de streaming da Omnia IA. Portanto, esta integração consome os eventos
que o endpoint efetivamente publicar, mas não comprova geração progressiva por
uma API pública da Omnia IA. Providers sem deltas podem concluir sem texto
reconstruível, pois o contrato não carrega a resposta completa no evento
terminal.

## Cobertura e comandos

`test/sse-stream.test.ts` cobre separação de frames entre blocos, múltiplos
eventos, Unicode, evento incompleto, ciclo GET/POST/DELETE, correlação, erro de
negócio, cancelamento e ausência de atualizações após abort.

Validações executadas no Front-end:

- `npm run typecheck` — aprovado.
- `npm run lint` — aprovado.
- `npm run build` — aprovado.
- `..\\chat-back\\node_modules\\.bin\\tsx.cmd --test test/sse-stream.test.ts` —
  8 aprovados.

O `package.json` do Front-end ainda não declara um runner/script próprio de
testes; o teste foi executado com o `tsx` já instalado no backend, sem adicionar
dependência.
