# App

## Papel

`src/App.tsx` coordena a abertura do widget, a visualização compacta/expandida,
mensagens, estado de conversa, conversa ativa e a operação de envio. A origem de
dados é criada uma vez por `createChatDataSource()` e compartilhada com os
hooks.

## Envio progressivo

Ao enviar texto, o App cria `request_id` e `message_id`, acrescenta a mensagem
do usuário e uma única mensagem provisória da Omnia (`<message_id>-ai`), e
define o estado `streaming`. `sendMessageStreaming` emite eventos tipados; cada
`message.delta` acrescenta conteúdo à mesma mensagem provisória.

`message.started` atualiza o ID e o estado da conversa. No sucesso, o App
confirma o texto reconstruído, atualiza sugestões e persiste no estado React o
ID/estado final da conversa. Erros de protocolo, transporte ou negócio encerram
o indicador de geração e preservam qualquer conteúdo parcial com o feedback de
erro já existente.

As callbacks verificam se o `AbortController` ainda é o ativo antes de atualizar
estado, evitando que eventos de uma solicitação antiga atinjam uma operação mais
recente. A solicitação é abortada ao iniciar outra mensagem, iniciar nova
conversa ou desmontar o App. O painel de histórico ainda não oferece seleção de
conversa.

## Compatibilidade e limitações

Os hooks continuam usando REST para carregar conversa, histórico, sugestões e
criar nova conversa. O `ChatDataSource.sendMessage` REST também permanece
disponível; o fluxo de geração da interface usa `sendMessageStreaming`.

Quando `VITE_API_BASE_URL` está ausente, a fonte mock emite eventos locais. Com
URL configurada, o adaptador abre o endpoint SSE e submete o POST correspondente.
O backend atual usa identidade `anonymous` e não há login ativo no frontend.

O contrato SSE não contém resposta completa no evento terminal. O App depende
dos deltas e não pode recuperar texto de um provider que conclua sem emitir
fragmentos. A integração pública com streaming da Omnia IA continua pendente;
veja [Task 24](../backend/task-24-ciclo-processamento-sse.md) e
[Task 25](../tasks-frontend/task-25.md).

O `useMessageFeedback` mantém avaliação apenas em estado React; não há
persistência de feedback conectada.
