# SuggestionList

## Estado atual

`SuggestionList` apresenta sugestões reais quando `VITE_API_BASE_URL` seleciona
o datasource REST. Sem URL, o Vite em desenvolvimento usa REST/SSE via proxy em `/` e o build usa mock. `VITE_CHAT_DATA_SOURCE=mock` força o mock mesmo com URL.
Stories usam fixtures sintéticas, sem chamadas de rede.

O `useChatData` carrega `GET /api/suggestions` na abertura do app. Em falha, o
componente mostra uma mensagem e um botão acessível para repetir a leitura; uma
lista vazia não cria ruído visual. O botão de sugestão chama o mesmo fluxo de
envio de mensagem usado pelo campo de texto.

## Contrato e segurança

```ts
interface Suggestion {
  suggestion_id: string;
  text: string;
}
```

O texto recebido é renderizado como filho textual do React, nunca como HTML. A
lista usa `section`, `ul`, `li` e botões nativos com nome acessível e foco
visível. O botão de recarga é operável por teclado.

O backend também oferece `POST /api/suggestions` e `DELETE /api/suggestions`,
mas o frontend não os chama. As sugestões da resposta SSE são atualizadas a
partir de `message.completed`; o backend persiste essas sugestões no próprio
processamento da mensagem.

## Estados e stories

- `loading`: região `role="status"`.
- `ready` sem itens: componente não renderiza conteúdo.
- `ready` com itens: chips como botões.
- `error`: região `role="alert"` com ação "Tentar novamente".

As stories `ComItens`, `Carregando`, `Vazia` e `Erro` usam fixtures locais.

## Limites

A sessão é individual e assinada. A verificação visual, de foco e de leitor de tela continua pendente
na interface. Consulte [task-25.md](../tasks-frontend/task-25.md).
