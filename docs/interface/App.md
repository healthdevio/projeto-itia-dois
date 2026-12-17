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
o indicador de geração, marcam qualquer conteúdo parcial como incompleto e
apresentam um erro claro. A nova tentativa é manual, usa novos IDs e avisa que a
mensagem anterior pode já ter sido registrada.

As callbacks verificam se o `AbortController` ainda é o ativo antes de atualizar
estado, evitando que eventos de uma solicitação antiga atinjam uma operação mais
recente. A solicitação é abortada ao fechar o chat, iniciar nova conversa ou
desmontar o App. O painel permite selecionar uma conversa carregada. A seleção interrompe o envio e exibe as mensagens em memória, sem reabrir a conversa no servidor.

## Compatibilidade e limitações

Os hooks continuam usando REST para carregar conversa, histórico, sugestões e
criar nova conversa. O `ChatDataSource.sendMessage` REST também permanece
disponível; o fluxo de geração da interface usa `sendMessageStreaming`.

Sem URL, o Vite em desenvolvimento usa REST/SSE via proxy em `/` e o build usa mock. `VITE_CHAT_DATA_SOURCE=mock` força o mock mesmo com URL. Com
URL configurada, o adaptador abre o endpoint SSE e submete o POST correspondente.
O Core separa conversas e sugestões por sessão individual assinada (`omnia_sid`). A sessão não autentica contas nem identifica tenants.

O contrato SSE não contém resposta completa no evento terminal. O App depende
dos deltas e não pode recuperar texto de um provider que conclua sem emitir
fragmentos. A integração pública com streaming da Omnia IA continua pendente;
veja [Task 24](../backend/task-24-ciclo-processamento-sse.md) e
[Task 25](../tasks-frontend/task-25.md).

O `useMessageFeedback` mantém avaliação apenas em estado React; não há
persistência de feedback conectada.
