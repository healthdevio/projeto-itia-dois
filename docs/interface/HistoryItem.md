# HistoryItem

## Identificação

- **Task:** Front-end [08] — Implementar sugestões e histórico
- **Arquivo:** `apps/chat-omnia/src/interface/history/HistoryItem.tsx`
- **Estado:** integrado para exibir resumos da lista REST; reabertura não disponível

## Objetivo

Representar **uma conversa anterior** dentro do `HistoryPanel`. Com `onSelect`, exibe botão nativo. Sem callback, exibe somente conteúdo.

## Props

```ts
interface HistoryItemProps {
  conversation: Conversation;
  isSelected?: boolean;
  onSelect?: (conversationId: string) => void;
}
```

## Campos exibidos (todos presentes no contrato)

| Exibição                                               | Origem                              |
| ------------------------------------------------------ | ----------------------------------- |
| Data da última alteração (pt-BR, em `<time dateTime>`) | `conversation.updated_at`           |
| Data de criação, quando diferente da última alteração  | `conversation.created_at`           |
| Contagem de mensagens (`N mensagem`/`N mensagens`)     | `conversation.messages.length`      |
| Prévia da última mensagem com autor (`Você` / `Omnia`) | `messages.at(-1).message` e `.role` |

`formatDateTime` retorna `null` para datas ausentes ou inválidas; nesse caso a
data não é renderizada e aparece o rótulo genérico "Conversa anterior". O texto
da mensagem vem do Back-end e é renderizado como **texto**, nunca como HTML.

## Pendências

- Avaliar reabertura persistente quando o Back-end expuser busca por ID de conversa.
- Confirmar se a prévia da última mensagem é desejada pelo produto (ela usa
  somente campos do contrato, mas é uma decisão de apresentação).
- Verificar aparência, zoom, teclado e leitor de tela na interface.
