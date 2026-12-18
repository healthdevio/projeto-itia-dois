# Task 25 — Integração REST/SSE da interface Chat Omnia

> O registro desta implementação está em `task-25.md`. O card original foi
> chamado de “task 15” no contexto de trabalho; a numeração e o nome do arquivo
> não foram renomeados. Não há `task-15.md` neste diretório.

## Estado real do cliente

`createChatDataSource()` escolhe o REST quando `VITE_API_BASE_URL` não está
vazia; sem ela, usa `mockChatDataSource`. O adaptador REST oferece:

- `GET /api/conversations/current` para conversa ativa e conversas anteriores;
- `GET /api/conversations/active` está disponível no backend, mas não é usado
  por este adaptador;
- `POST /api/conversations/rotate` para iniciar uma conversa;
- `GET /api/suggestions` para carregar as sugestões;
- `POST /api/messages` como caminho REST síncrono, mantido no datasource;
- ciclo SSE em `GET /api/chat/stream`, `POST
/api/chat/stream/:connectionId/message` e `DELETE
/api/chat/stream/:connectionId`.

O primeiro GET envia `Accept: text/event-stream` e `X-Request-Id`. O evento
`connection.opened` entrega `connectionId` e, opcionalmente, `requestId`. O
cliente então envia o `ChatRequest` JSON no POST e exige HTTP 202 com os mesmos
IDs de conexão e requisição. O Core separa conversas e sugestões por sessão individual assinada (`omnia_sid`). A sessão não autentica contas nem identifica tenants.

`App.tsx` gera `request_id` e `message_id` com `crypto.randomUUID()` (fallback
local baseado em tempo e aleatoriedade). Cada tentativa manual gera IDs novos.
Não existe idempotência documentada para `request_id`. O backend grava a
mensagem do usuário antes de chamar o provider; repetir pode registrar uma
mensagem duplicada, por isso a interface avisa antes de oferecer a nova
tentativa.

## Eventos e estados

`src/transport/sse/sse-parser.ts` consome `ReadableStream` em blocos UTF-8,
aceita LF/CRLF, comentários, IDs e múltiplas linhas `data`; frame incompleto no
fim não é despachado. `restChatDataSource.ts` valida JSON, correlação, ordem e
evento terminal. Eventos de conversa esperados:

| Evento              | Campos importantes                                                |
| ------------------- | ----------------------------------------------------------------- |
| `message.started`   | `request_id`, `conversation_id`, `message_id`, `state: streaming` |
| `message.delta`     | os três IDs e `delta: string`                                     |
| `message.completed` | os três IDs, `state: success`, `suggestions`, `config`            |
| `message.error`     | os três IDs, `state: error`, `error` seguro                       |

`message.completed` não repete a resposta. O cliente concatena os deltas em
ordem. Evento desconhecido é ignorado; payload conhecido malformado falha a
requisição. GET/POST, abertura do canal, timeouts e leitura usam `AbortSignal`;
ao terminar ou falhar, o datasource tenta `DELETE` com um sinal independente.
O App também cancela ao fechar o chat, iniciar outra conversa ou desmontar.

O contrato de domínio usa `idle`, `streaming`, `success` e `error`; não há
`thinking`. `ChatStateView` mapeia a conversa inicial vazia para `greeting`, usa
`streaming` para o indicador `role="status"` e `error` para a região de alerta.
Quando há texto parcial e a operação falha/interrompe, ele permanece visível e
`MessageItem` o marca como incompleto. A resposta parcial nunca é tratada como
concluída. A ação "Tentar novamente" é manual, avisa sobre possível duplicidade
e envia uma nova mensagem com novos IDs; não há retry automático.

## Backend existente e limite de ponta a ponta

O backend **tem rotas SSE do Chat Back**: `SseController` implementa GET, POST
e DELETE do ciclo acima. Também há os endpoints REST de conversa e sugestões.
`GET /api/conversations/current` inclui `active_conversation.messages` e
`history`, uma lista separada de conversas anteriores inativas, ordenadas por
`updated_at` e limitada a 20. Não é apenas a lista de mensagens atuais.

Isso não equivale a uma API pública de streaming da Omnia IA. A Task 24 conecta
o controller ao processamento e provider disponível; o provider Echo não emite
deltas, e não há contrato/integração pública separada da Omnia IA no fluxo.
Portanto, os testes validam o cliente contra streams simulados e não provam uma
resposta progressiva real da Omnia IA.

Para completar essa validação, o backend/time de IA precisa fornecer ou
confirmar: provider real com emissão progressiva de deltas; correspondência dos
eventos e campos desta tabela; método de autenticação e cabeçalhos; erro seguro
antes/depois de `message.started`; cancelamento propagado ao provider e
persistência final; e, antes de qualquer retomada futura, idempotência e replay
com cursor. Nenhuma rota nova foi inventada nesta task.

## Histórico e sugestões

`SuggestionList` carrega `GET /api/suggestions` pelo datasource REST quando a
URL está configurada; mock e fixtures continuam disponíveis. Selecionar uma
sugestão usa o mesmo caminho normal de envio. A lista vazia é silenciosa e
falhas agora oferecem recarga. O frontend não chama `POST`/`DELETE
/api/suggestions`; sugestões de uma resposta concluída vêm do evento SSE.

`HistoryPanel` recebe `history` de `GET /api/conversations/current` e mostra
resumos de conversas anteriores. O backend não tem rota para buscar/reabrir uma
conversa encerrada por ID: itens são informativos, não selecionáveis. Falhas
agora oferecem recarga. O botão existente "Nova conversa" usa
`POST /api/conversations/rotate`.

## Limitações e status

1. **Testes SSE no CI — resolvido.** O app usa `node:test` nativo com
   `node --experimental-strip-types --test test/*.test.ts`; `tsx` não é
   necessário. `npm test` cobre todos os arquivos `test/*.test.ts`. CI chama o
   script após lint e antes do build. `tsconfig.test.json` inclui testes no
   typecheck; ESLint já cobre a pasta; o build não inclui `test/`.
2. **Streaming ponta a ponta com a API pública da Omnia IA — bloqueado pelo
   backend/time de IA.** O serviço Chat Back tem SSE, mas falta a integração
   pública da Omnia IA e confirmação do provider real. A suíte local usa fetch e
   streams simulados sem rede.
3. **Retomada de SSE — bloqueada por contrato/backend.** Não há ID de evento,
   `Last-Event-ID`, replay nem idempotência por `request_id`. O cliente não
   reconecta automaticamente para evitar duplicar mensagens ou efeitos do
   Host. Uma proposta textual está em
   [`proposta-retomada-sse-frontend.md`](../backend/proposta-retomada-sse-frontend.md);
   não está aplicada.
4. **Histórico/sugestões — resolvido parcialmente.** Sugestões REST, lista de
   conversas anteriores, vazio, carregamento, erro e recarga estão ligados ao
   datasource. Reabrir conversa anterior depende de endpoint backend. A
   validação visual, teclado e leitor de tela continua pendente na interface.

## Testes e validações

O runner é `node:test`, fornecido pelo Node 26 do CI; não é Vitest e não usa
`tsx`. Antes desta continuação, a suíte tinha **16 testes**, todos aprovados; o
registro antigo de **8** está desatualizado. A suíte ampliada tem **22 testes**
e cobre parser e ordem de eventos, conclusão, erro terminal, desconexão sem
terminal, cancelamento, payload malformado, evento desconhecido,
IDs/correlação, timeout, caracteres Unicode e texto com quebra de linha, `%s` e
HTML literal. Também valida os endpoints REST de sugestões e histórico.

Comandos da interface: `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`,
`npm run build`, `npm run build-storybook` e `npm run format:check` da raiz. O CI
executa typecheck (incluindo `test/`), lint, testes e build. Testes automatizados
e build do Storybook não substituem verificação visual nem integração real.

## Numeração

O registro do repositório continua em `docs/tasks-frontend/task-25.md` (Task
25). O card desta integração foi chamado de “task 15” no contexto informado,
mas não há arquivo `task-15.md` em `docs/tasks-frontend/`. O nome e a numeração
do registro não foram alterados.
