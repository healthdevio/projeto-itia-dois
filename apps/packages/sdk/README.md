# Chat Omnia SDK

`@projeto-chat-omnia/sdk` is a dependency-free TypeScript package for four integration surfaces: applications that call the Chat Omnia API (`./client`), browser widgets embedded by a Host (`./embed`), Host servers that verify embed tokens and execute tools (`./server`), and systems that implement the backend's Host adapter contract (`./host`). The package root re-exports the Client and Host APIs; use the dedicated entry points for browser and server code so Node-only modules do not enter a browser bundle.

## Requirements and installation

- Node.js 18 or later, with `fetch`, `AbortSignal`, and Web Streams.
- ESM consumers (the package uses Node's `NodeNext` module layout).
- TypeScript consumers may use the bundled declaration files; no runtime dependency is required.

A versão local 0.0.1 pode ser instalada via tarball. Publicação em registry não verificada.

```sh
# Na raiz do monorepo
cd apps/packages/sdk
npm pack
# Em outro terminal, na raiz do consumidor, ajuste o caminho absoluto
npm install /caminho/para/projeto-chat-omnia-sdk-0.0.1.tgz
```

## Client

Import REST and SSE client APIs from the dedicated entry point:

```ts
import { ChatOmniaClient, type ChatRequest } from '@projeto-chat-omnia/sdk/client';

const client = new ChatOmniaClient({ baseUrl: 'https://chat.example.test' });
const current = await client.getCurrentConversation();

const request: ChatRequest = {
  request_id: crypto.randomUUID(),
  message_id: crypto.randomUUID(),
  message: 'Olá',
  origin: 'host-app',
};
const response = await client.sendMessage(request);
```

Configuration accepts an absolute HTTP(S) `baseUrl`, optional consumer supplied `headers`, and an optional `fetch` implementation for tests or compatible runtimes. The client uses credentials: include. Preserve the signed omnia_sid cookie between requests. Node consumers must manage cookies explicitly per session. A session does not authenticate an account.

REST methods:

- `getCurrentConversation(signal?)` — `GET /api/conversations/current`.
- `getActiveConversation(signal?)` — `GET /api/conversations/active`.
- `startNewConversation(signal?)` — `POST /api/conversations/rotate`.
- `sendMessage(request, signal?)` — `POST /api/messages`.

Each method unwraps the backend `{ success, data, error? }` response envelope and returns the typed `data` value. The public independent types cover requests, responses, messages, conversation views, states, suggestions, and chat configuration.

### Streaming

The backend supports this connection cycle: `GET /api/chat/stream`, `POST /api/chat/stream/:connectionId/message` (HTTP 202), then `DELETE /api/chat/stream/:connectionId`. `streamMessage` implements that cycle, validates the opening/acknowledgement and event correlation/order, appends `message.delta` values, calls `onEvent`, and attempts to delete the connection after success, error, or cancellation.

```ts
const result = await client.streamMessage(request, {
  signal: abortController.signal,
  onEvent(event) {
    if (event.event === 'message.delta') renderPartial(event.data.delta);
  },
});
console.log(result.ai_response, result.suggestions);
```

Events exposed to the callback are `message.started`, `message.delta`, `message.completed`, and `message.error`. Unknown events are ignored. The backend does not implement replay, `Last-Event-ID`, idempotency, or automatic reconnection; the SDK does not add these behaviors. Streaming tests use mocked fetch streams. They do not validate a live progressive AI provider.

## Host adapter contract

Host integrations import only the Host module:

```ts
import { defineHostAdapter } from '@projeto-chat-omnia/sdk/host';

const adapter = defineHostAdapter({
  async loadConversationContext({ principal, conversation_id, signal }) {
    return {
      chat_context: { user: { id: principal.user_id } },
      tools: [],
    };
  },
  async executeTool({ principal, tool_call, signal }) {
    // Revalidate access in the Host before performing the operation.
    return { accepted: true, user_id: principal.user_id, call_id: tool_call.id };
  },
});
```

`defineHostAdapter` checks that both required methods are present and retains the concrete adapter type. Public contracts cover `HostPrincipal`, context requests/results, tools, tool calls, recursive JSON outputs, `AbortSignal`, and the seven backend `HostErrorCode` values. `HostIntegrationError` can represent a rejected adapter operation.

The backend's `HOST_INTEGRATION_CONTRACT_VERSION` is currently `1.0.0`. For the HTTP adapter, the Core sends `POST /api/omnia/context` and `POST /api/omnia/tools/execute`, with a service Bearer key and `X-Omnia-Contract-Version: 1.0.0`. The backend supports `none`, `http`, and `registry` adapter modes. In `http` mode, configure `HOST_CONTEXT_ENABLED=1`, `HOST_HTTP_BASE_URL`, and `HOST_HTTP_API_KEY`; Registry mode validates signed one-use embed credentials and selects the registered Host. Host context and tool execution are wired into the message-processing flow when the configured adapter and tool calling are enabled. The Host must still revalidate identity, grants, and resource ownership on every operation.

## Browser embed and Host server helpers

The `./embed` entry point contains browser types for `window.Omnia`, screen context, embed events, and action decisions. The widget is served separately by the Chat Omnia deployment and exposes `init({ systemId, tokenProvider })`. The Host application supplies a fresh signed token from its own authenticated backend; the browser must not hold the signing secret. On navigation call `setContext`/`updateContext`, and call `destroy` on logout or unmount.

The `./server` entry point is Node-only. `issueEmbedToken` creates a short-lived v2 token with a nonce after the Host has authenticated the active session and allowed the requested page. `createOmniaHost` provides a protocol handler for context and tool execution, filters tools by grants, validates input/output through Host-supplied validators, and supports a separate `decide` path for confirmed writes. `postgresActions` is an optional PostgreSQL action store; it is not required for read-only integrations. These helpers do not replace Host authentication, authorization, CSRF defenses, database ownership checks, or transaction design. Keep signing keys and API keys in the Host server environment.

The package does not fetch or configure the widget script, create a Host API route, or manage the Host application's login/session. Those pieces stay in the consuming application so the SDK remains usable across products and frameworks.

## Errors and cancellation

REST and SSE operations reject with `ChatOmniaError`, which has a stable `code` and optional HTTP `status`, backend `requestId`, and `cause`. Codes include `CONFIGURATION`, `AUTHENTICATION`, `VALIDATION`, `HTTP`, `NETWORK`, `INVALID_RESPONSE`, `STREAM`, `PARSING`, and `CANCELED`. Host adapters can reject with `HostIntegrationError` and a backend Host error code.

Pass an `AbortSignal` to REST operations or in `streamMessage` options. Cancellation is propagated to fetch. A stream cancellation also triggers a best-effort `DELETE` with an independent request; backend-side effects are not claimed to be reversible.

The SDK does not log messages, headers, or credentials. It does not add authentication, retries, timeouts, or reconnection behavior.

## Types, compatibility, and versioning

Public SDK types are maintained in this package and do not import backend modules in production builds. Compile-time conformance checks compare SDK REST, SSE, and Host types against the backend's implemented TypeScript contracts without adding a runtime dependency. The backend currently re-exports its REST request/response types from this SDK, so those REST type checks also guard the dependency direction already used by the project.

The SDK follows independent SemVer: `MAJOR` for incompatible public API changes, `MINOR` for compatible additions, and `PATCH` for compatible fixes. Backend releases do not determine the SDK version. Current package version: `0.0.1`.

## Development checks

From `apps/packages/sdk`:

```sh
npm run typecheck
npm test
npm pack
```

`npm test` builds the package, runs mocked REST/Host/SSE tests, checks compile-time backend conformance, and installs a local tarball into a temporary consumer to validate runtime entry points and TypeScript declarations. It does not call a real API or external AI service.

Legacy orchestration and Knowledge contract files in the repository are not exported or included in the SDK tarball; they remain internal project contracts and are outside these Client and Host entry points.
