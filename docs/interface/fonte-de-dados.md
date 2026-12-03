# Fonte de dados da Interface

**Estado:** atualizado a partir do código do checkout; veja o estado específico de
acessibilidade em [acessibilidade.md](acessibilidade.md).

## Seleção da fonte

`createChatDataSource()` escolhe a fonte usada pelos hooks:

- sem `VITE_API_BASE_URL`, usa `mockChatDataSource` com fixtures em memória;
- com `VITE_API_BASE_URL`, cria `RestChatDataSource` e usa `fetch` para as rotas
  `/api/...`.

O adaptador REST recebe `getToken` por opção. Sem callback injetado, lê
`VITE_AUTH_TOKEN`. Não há fluxo de login OIDC interativo no frontend.

## Arquivos

| Arquivo                                    | Papel                                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| `src/types/chat-contracts.ts`              | Tipos de conversa, mensagem, sugestão, request e response.                    |
| `src/transport/ChatDataSource.ts`          | Contrato consumido pelos hooks e componentes de aplicação.                    |
| `src/transport/createChatDataSource.ts`    | Seleciona o mock ou REST conforme a URL configurada.                          |
| `src/transport/mockChatDataSource.ts`      | Fixtures e simulação local.                                                   |
| `src/transport/rest/restChatDataSource.ts` | Requisições HTTP, Bearer opcional e leitura de `ApiResponse<T>`.              |
| `src/hooks/useChatData.ts`                 | Carrega conversa, histórico e sugestões; estados `loading`, `ready`, `error`. |
| `src/hooks/useNewConversation.ts`          | Coordena a rotação da conversa pela fonte selecionada.                        |
| `src/hooks/useMessageFeedback.ts`          | Estado visual do feedback; envio é callback opcional.                         |

## Contrato e rotas

`ChatDataSource` define `getSuggestions`, `getHistory`,
`getCurrentConversation`, `startNewConversation` e `sendMessage`.
`RestChatDataSource` implementa:

| Método | Rota                         | Uso                                    |
| ------ | ---------------------------- | -------------------------------------- |
| `GET`  | `/api/suggestions`           | Obtém sugestões.                       |
| `GET`  | `/api/conversations/current` | Obtém conversa ativa e histórico.      |
| `POST` | `/api/conversations/rotate`  | Inicia outra conversa.                 |
| `POST` | `/api/messages`              | Envia mensagem; propaga `AbortSignal`. |

O adaptador desembrulha `{ success: true, data }`, trata envelope inválido como
erro e lê `X-Request-Id`. A seleção de uma sugestão envia seu texto como
mensagem; não chama `POST` nem `DELETE /api/suggestions`.

## Fluxo

```text
createChatDataSource()
  ├── sem VITE_API_BASE_URL → mockChatDataSource
  └── com VITE_API_BASE_URL → RestChatDataSource
        ↓
ChatDataSource
  ├── useChatData → conversa, histórico, sugestões
  ├── useNewConversation → POST /api/conversations/rotate
  └── App → POST /api/messages → resposta REST completa
```

Os componentes visuais não conhecem a origem dos dados. `App.tsx` mantém
mensagens novas em estado React; mensagens recebidas ao carregar a conversa
são convertidas do contrato `role: user|assistant` para
`author: user|omnia`.

## Limites atuais

- REST está implementado, mas depende de URL e credencial configuradas no
  ambiente; não há login OIDC interativo.
- O envio de mensagem é REST e recebe a resposta completa. O widget não consome
  SSE nem faz streaming token a token.
- O histórico apresenta itens informativos, sem selecionar/abrir conversa.
- O feedback não é persistido: `App` não injeta `submitFeedback`.
- O estado de carregamento dos hooks (`loading`, `ready`, `error`) é distinto da
  máquina de estados da conversa (`idle`, `streaming`, `success`, `error`).
- Não há suíte de testes de interface.

Consulte [Conversation.md](../../docs/backend/Conversation.md),
[Suggestion.md](../../docs/backend/Suggestion.md) e
[acessibilidade.md](acessibilidade.md) para contratos e requisitos de interface.
