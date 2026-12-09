# ChatStateView

## Estados atuais

O contrato único está em `apps/chat-omnia/src/types/chat-contracts.ts`:

- `idle`: não adiciona aviso visual.
- `streaming`: indicador de resposta em andamento (`role="status"`).
- `success`: a resposta concluída está na lista de mensagens.
- `error`: mensagem de falha, possível aviso de duplicidade e botão manual
  "Tentar novamente".
- `greeting`: apresentação local usada quando a conversa está vazia; não é
  estado do backend.

`thinking` não existe no contrato atual. O App mapeia `idle` para `greeting` na
conversa inicial e preserva os demais nomes de domínio.

## Interrupção e nova tentativa

Se uma conexão SSE falhar após receber deltas, `MessageItem` mantém o texto e o
marca como trecho incompleto. A nova tentativa é iniciada somente pelo botão do
usuário e usa novos `request_id` e `message_id`. Como o backend persiste a
mensagem do usuário antes da geração, a interface avisa que uma tentativa
anterior pode já ter sido registrada.

O botão é nativo e tem foco visível. O estado e a ação têm stories; a inspeção
visual, de teclado e de leitor de tela ainda exige a interface.
