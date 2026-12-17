# Documentação da Interface — Chat Omnia

Esta pasta reúne a documentação da camada de Interface do Chat Omnia. A interface permite abrir o chat, alternar entre visualização compacta e expandida, enviar mensagens pelo cliente REST/SSE, apresentar sugestões e resumir conversas anteriores.

## Como navegar

Os documentos de componentes usam o mesmo nome do arquivo React correspondente (`.tsx`), conforme a convenção adotada para facilitar a localização da documentação.

### Componentes de chat

- [`FloatingChatButton.md`](FloatingChatButton.md) — botão flutuante que abre ou fecha a interface.
- [`MiniChat.md`](MiniChat.md) — visualização compacta do chat.
- [`ExpandedChat.md`](ExpandedChat.md) — visualização expandida.
- [`ChatHeader.md`](ChatHeader.md) — cabeçalho reutilizado nas visualizações do chat.

### Mensagens e entrada

- [`MessageItem.md`](MessageItem.md) — apresentação de uma mensagem individual.
- [`MessageList.md`](MessageList.md) — apresentação da lista de mensagens.
- [`ChatInput.md`](ChatInput.md) — entrada de texto e ação de envio.

### Estados visuais

- [`ChatStateView.md`](ChatStateView.md) — apresentação dos estados visuais da interface.
- [`LoadingIndicator.md`](LoadingIndicator.md) — indicador visual de carregamento.

### Sugestões e histórico

- [`SuggestionList.md`](SuggestionList.md) — apresentação e seleção de sugestões.
- [`HistoryPanel.md`](HistoryPanel.md) — área de apresentação do histórico.
- [`HistoryItem.md`](HistoryItem.md) — item individual do histórico.
- [`fonte-de-dados.md`](fonte-de-dados.md) — `ChatDataSource`, adaptador mock e ponto de troca pelo REST.

### Aplicação e arquitetura

- [`App.md`](App.md) — coordenação da interface e estado compartilhado.
- [`embed.md`](embed.md) — incorporação da interface em outros sites via iframe.
- [`configuracao_ambiente.md`](configuracao_ambiente.md) — configuração do ambiente de desenvolvimento.
- [`storybook.md`](storybook.md) — execução, stories, controles e verificação do catálogo.
- [`estrutura_componentes.md`](estrutura_componentes.md) — organização das pastas e responsabilidades.
- [Task 25 — Integração do Chat Omnia ao SSE](../tasks-frontend/task-25.md) — cliente SSE, parser incremental e ciclo visual da resposta progressiva.

## Status e precisão

A documentação distingue o registro histórico do código atual. Sem URL, o Vite em desenvolvimento usa REST/SSE via proxy em `/` e o build usa mock. `VITE_CHAT_DATA_SOURCE=mock` força o mock mesmo com URL. Não há login OIDC interativo nem persistência de feedback conectada. O painel permite selecionar uma conversa carregada. A seleção interrompe o envio e exibe as mensagens em memória, sem reabrir a conversa no servidor.

As descrições históricas de props e detalhes de implementação devem ser conferidas nos arquivos `.tsx` atuais antes de serem tratadas como contratos definitivos. O código atual já contém cliente REST configurável e as Tasks 08–10 implementadas; não use a descrição anterior de fixtures sem Core como estado atual. Consulte [fonte-de-dados.md](fonte-de-dados.md) e a auditoria de [acessibilidade](acessibilidade.md).

## Validações recomendadas

Antes de integrar alterações na documentação:

1. Conferir os nomes e caminhos reais dos componentes.
2. Conferir cada descrição de props e comportamento contra o código atual.
3. Atualizar links internos se arquivos forem renomeados.
4. Executar `git diff --check`.
5. Revisar `git diff` antes de criar o commit.
6. Quando houver alterações de código relacionadas, executar os comandos de validação definidos pelo projeto, como typecheck/build e testes aplicáveis.
