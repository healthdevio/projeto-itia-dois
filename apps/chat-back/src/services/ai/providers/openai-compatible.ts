import {
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from '../../../models/chat-config.js';
import { AIError } from '../error.js';
import { toChatMessages } from '../prompt.js';
import { resolvePrompt } from '../prompts.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
  ChatMessage,
} from '../provider.js';
import {
  loadOpenAICompatibleConfig,
  type OpenAICompatibleOptions,
} from './openai-compatible/config.js';
import {
  buildHttpError,
  classifyFetchFailure,
  combineAbortSignals,
} from './openai-compatible/http-errors.js';
import { readChatCompletionStream } from './openai-compatible/stream-reader.js';
import { generateFollowUpSuggestions } from './openai-compatible/suggestions.js';

export type { OpenAICompatibleOptions } from './openai-compatible/config.js';

export function createOpenAICompatibleProvider(
  env: NodeJS.ProcessEnv = process.env,
  options: OpenAICompatibleOptions = {},
): AIProvider {
  const providerName = (options.providerName ?? 'openai').trim() || 'openai';
  const displayName =
    (options.displayName ?? providerName).trim() || providerName;
  const config = loadOpenAICompatibleConfig(env, options);

  async function requestCompletion(
    messages: ChatMessage[],
    maxTokens: number,
    stream: boolean,
    signal?: AbortSignal,
  ): Promise<Response> {
    const combinedSignal = combineAbortSignals(config.timeoutMs, signal);
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: stream ? 'text/event-stream' : 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          max_tokens: maxTokens,
          stream,
        }),
        signal: combinedSignal,
      });
    } catch (error) {
      throw classifyFetchFailure(displayName, error, config.timeoutMs, signal);
    }

    if (!response.ok) {
      throw await buildHttpError(displayName, response);
    }

    return response;
  }

  async function complete(
    messages: ChatMessage[],
    maxTokens: number,
    signal?: AbortSignal,
  ): Promise<string> {
    const response = await requestCompletion(
      messages,
      maxTokens,
      false,
      signal,
    );
    const data = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    } | null;
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new AIError(`${displayName} retornou resposta vazia`, undefined, {
        retryable: true,
        code: 'empty_response',
      });
    }
    return content.trim();
  }

  async function completeStream(
    messages: ChatMessage[],
    maxTokens: number,
    onDelta?: (delta: string) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<string> {
    const response = await requestCompletion(messages, maxTokens, true, signal);
    return readChatCompletionStream(
      response,
      displayName,
      config.streamIdleTimeoutMs,
      onDelta,
      signal,
    );
  }

  return {
    name: providerName,
    describe: () => `modelo ${config.model} em ${config.baseUrl}`,
    async respond(input: AIProviderRequest): Promise<AIProviderResponse> {
      if (!config.apiKey) {
        throw new AIError(`${config.apiKeyEnvName} não configurada`);
      }

      const chatConfig: ChatConfig = {
        ...DEFAULT_CHAT_CONFIG,
        ...input.config,
      };
      const template = resolvePrompt(input.tenant);
      const messages = toChatMessages(
        input.message,
        input.context,
        chatConfig,
        template,
        config.ignoreConfig,
      );

      const response = input.onDelta
        ? await completeStream(
            messages,
            config.maxTokens,
            input.onDelta,
            input.signal,
          )
        : await complete(messages, config.maxTokens, input.signal);

      const suggestions = await generateFollowUpSuggestions(
        complete,
        input.message,
        response,
        template,
        config.noSuggestions,
        input.signal,
      );

      return { response, suggestions };
    },
  };
}
