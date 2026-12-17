# HistoryPanel

## Estado atual

O painel apresenta **conversas anteriores**, não as mensagens da conversa ativa.
`GET /api/conversations/current` fornece ambos: `active_conversation.messages`
vai para `MessageList`; `history` vai para `HistoryPanel` e contém conversas
encerradas, em ordem decrescente de atualização, com limite atual de 20.

O painel está ligado ao datasource REST quando `VITE_API_BASE_URL` está
configurada; o modo mock continua disponível para Storybook e execução local.
Na falha de leitura, mostra erro e ação "Tentar novamente". Em resposta vazia,
permanece visualmente silencioso. No modo compacto, o painel pode ser aberto por
um botão; no expandido, aparece ao lado das mensagens.

## Acessibilidade e conteúdo

- O controle de abrir/recolher é um botão nativo com `aria-expanded` e
  `aria-controls`.
- A lista usa `<ol>` e cada `HistoryItem` com onSelect inclui botão.
- Carregamento usa `role="status"`; falha usa `role="alert"` e botão de recarga.
- Texto e prévia vindos do backend são renderizados como texto.

## Limite do contrato

O backend não oferece rota para buscar ou reabrir conversa anterior por ID. O painel permite selecionar uma conversa carregada. A seleção interrompe o envio e exibe as mensagens em memória, sem reabrir a conversa no servidor. `POST
/api/conversations/rotate` já é usado pelo botão "Nova conversa" no cabeçalho.
Stories usam fixtures sintéticas e não fazem requests.

A sessão é individual e assinada. A validação visual e de acessibilidade no navegador continua
pendente na interface. Consulte [task-25.md](../tasks-frontend/task-25.md).
