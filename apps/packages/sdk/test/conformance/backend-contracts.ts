import type { ChatRequest, ChatResponse } from '../../src/contracts.js';
import type { ChatOmniaStreamEvent } from '../../src/client/sse-contracts.js';
import type { HostAdapter } from '../../src/host/contracts.js';
import type { ChatRequest as BackendChatRequest } from '../../../../chat-back/src/models/chat-request.js';
import type { ChatResponse as BackendChatResponse } from '../../../../chat-back/src/models/chat-response.js';
import type { SSEEvent as BackendSseEvent } from '../../../../chat-back/src/models/sse-events.js';
import type { HostIntegration as BackendHostIntegration } from '../../../../chat-back/src/models/host-integration.js';

// Backend REST model types intentionally re-export the SDK contracts. These
// compile-time assertions catch drift without adding backend imports to builds.
declare const sdkChatRequest: ChatRequest;
declare const backendChatRequest: BackendChatRequest;
const backendAcceptsChatRequest: BackendChatRequest = sdkChatRequest;
const sdkAcceptsChatRequest: ChatRequest = backendChatRequest;

declare const sdkChatResponse: ChatResponse;
declare const backendChatResponse: BackendChatResponse;
const backendAcceptsChatResponse: BackendChatResponse = sdkChatResponse;
const sdkAcceptsChatResponse: ChatResponse = backendChatResponse;

declare const sdkHost: HostAdapter;
declare const backendHost: BackendHostIntegration;
const backendAcceptsHost: BackendHostIntegration = sdkHost;
const sdkAcceptsHost: HostAdapter = backendHost;

declare const sdkSseEvent: ChatOmniaStreamEvent;
declare const backendSseEvent: BackendSseEvent;
const backendAcceptsSseEvent: BackendSseEvent = sdkSseEvent;
const sdkAcceptsSseEvent: ChatOmniaStreamEvent = backendSseEvent;

export type BackendContractConformance =
  typeof backendAcceptsChatRequest extends BackendChatRequest
    ? typeof sdkAcceptsChatRequest extends ChatRequest
      ? typeof backendAcceptsChatResponse extends BackendChatResponse
        ? typeof sdkAcceptsChatResponse extends ChatResponse
          ? typeof backendAcceptsHost extends BackendHostIntegration
            ? typeof sdkAcceptsHost extends HostAdapter
              ? typeof backendAcceptsSseEvent extends BackendSseEvent
                ? typeof sdkAcceptsSseEvent extends ChatOmniaStreamEvent
                  ? true
                  : false
                : false
              : false
            : false
          : false
        : false
      : false
    : false;
