# SDK do Chat Omnia

Cliente TypeScript independente de UI para os endpoints REST existentes do Chat Omnia. Centraliza URL, headers fornecidos pelo consumidor, transporte HTTP, cancelamento por `AbortSignal` e erros. Não contém regras de negócio, execução de ferramentas, autorização nem lógica da IA.

## Build e instalação

O pacote usa ESM e não exige React ou Vite. `npm run build` gera o artefato em `dist`; `npm pack` cria um tarball instalável que contém somente o build e este README. O pacote está pronto para publicação, mas ainda não foi publicado em um registry.

```sh
npm run build
npm pack
npm install ./projeto-chat-omnia-sdk-0.0.1.tgz
```

## Inicialização

```ts
import { ChatOmniaClient } from '@projeto-chat-omnia/sdk';

const client = new ChatOmniaClient({
  baseUrl: 'https://api.example.test',
  // Headers definidos pelo consumidor, se necessários.
});

const conversation = await client.getCurrentConversation();
```

## Configuração

- `baseUrl`: URL absoluta HTTP(S), sem credenciais embutidas.
- `headers`: headers opcionais da aplicação consumidora.
- `fetch`: implementação opcional para runtimes compatíveis e testes.

O backend atual injeta identidade anônima temporária e ainda não define autenticação, identidade pública do Host ou tenant. O SDK não presume esses contratos. Todas as operações aceitam `AbortSignal` opcional. Timeout e retry não estão configurados.

## API pública e tipos

- `getCurrentConversation(signal?)` — `GET /api/conversations/current`, retorna `ConversationView`.
- `getActiveConversation(signal?)` — `GET /api/conversations/active`, retorna `Conversation`.
- `startNewConversation(signal?)` — `POST /api/conversations/rotate`, retorna `Conversation`.
- `sendMessage(request, signal?)` — `POST /api/messages`, usa `ChatRequest` e retorna `ChatResponse`.

O pacote exporta `ChatRequest`, `ChatResponse`, `Conversation`, `ConversationView`, `ConversationMessage`, `ConversationState`, `Message`, `Suggestion`, `ChatConfig`, `ChatConfigInput` e os tipos de configuração associados. As declarações vêm de `src/contracts.ts`, sem imports para caminhos internos do backend. Esse módulo também é a fonte dos tipos REST que os modelos do backend reexportam; schemas e validações permanecem no backend.

Os contratos legados de orquestração/Knowledge na pasta `contracts/` continuam internos, usados pela Omnia IA. Não fazem parte do build nem do tarball do SDK.

## Erros

Falhas rejeitam a Promise como `ChatOmniaError`, com `code` e, quando disponíveis, `status` e `requestId` (`X-Request-Id`). Códigos: `CONFIGURATION`, `AUTHENTICATION` (HTTP 401/403), `VALIDATION` (HTTP 400), `HTTP`, `NETWORK`, `INVALID_RESPONSE` e `CANCELED` (AbortSignal ou HTTP 499). Headers e credenciais não são registrados.

```ts
import { ChatOmniaError } from '@projeto-chat-omnia/sdk';

try {
  await client.getCurrentConversation();
} catch (error) {
  if (error instanceof ChatOmniaError) {
    console.error(error.code, error.status, error.requestId);
  }
}
```

## Recursos pendentes

- Autenticação, identidade do Host e tenant aguardam contratos do backend.
- O frontend usa SSE em `GET /api/chat/stream`, `POST /api/chat/stream/:connectionId/message` e `DELETE /api/chat/stream/:connectionId`. O SDK ainda não expõe essa comunicação progressiva.
- O retorno do resultado de ferramentas do Host para a Omnia IA (Integração Host 05) continua aguardando suas dependências de IA.
- Não há métodos dedicados de histórico ou sugestões; a consulta atual inclui `history` na view.

## Verificação local

```sh
npm run typecheck
npm test
```

Os testes usam `fetch` mockado e não acessam serviços externos.
