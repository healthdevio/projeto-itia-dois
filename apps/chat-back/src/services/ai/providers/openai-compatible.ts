import {
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from '../../../models/chat-config.js';
import type { ResolvedPromptTemplate } from '../../../models/prompt-template.js';
import {
  readSuggestions,
  type Suggestion,
} from '../../../models/suggestion.js';
import { AIError } from '../error.js';
import {
  extractJsonArray,
  toChatMessages,
  toSuggestionPrompt,
} from '../prompt.js';
import { resolvePrompt } from '../prompts.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
  ChatMessage,
} from '../provider.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_MAX_TOKENS = 1024;
const DEFAULT_TIMEOUT_MS = 300_000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 600_000;
const SUGGESTIONS_MAX_TOKENS = 300;
const MAX_SSE_BUFFER_CHARS = 256 * 1024;

export interface OpenAICompatibleOptions {
  providerName?: string;
  displayName?: string;
  envPrefix?: string;
  defaultBaseUrl?: string;
  defaultModel?: string;
}

interface OpenAICompatibleConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  noSuggestions: boolean;
  apiKeyEnvName: string;
}

interface ChatCompletionStreamChunk {
  choices?: Array<{
    delta?: { content?: string | null };
    message?: { content?: string | null };
  }>;
}

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  name: string,
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AIError(`${name} deve ser um inteiro positivo, recebido: ${raw}`);
  }
  return parsed;
}

function loadConfig(
  env: NodeJS.ProcessEnv,
  options: OpenAICompatibleOptions,
): OpenAICompatibleConfig {
  const prefix = (options.envPrefix ?? 'OPENAI').trim();
  const apiKeyEnvName = `${prefix}_API_KEY`;
  const baseUrlEnvName = `${prefix}_BASE_URL`;
  const modelEnvName = `${prefix}_MODEL`;
  const maxTokensEnvName = `${prefix}_MAX_TOKENS`;
  const timeoutEnvName = `${prefix}_TIMEOUT_MS`;

  const apiKey = (env[apiKeyEnvName] ?? '').trim();
  const baseUrl = (
    env[baseUrlEnvName] ||
    options.defaultBaseUrl ||
    DEFAULT_OPENAI_BASE_URL
  ).replace(/\/+$/, '');
  const model = (
    env[modelEnvName] ||
    options.defaultModel ||
    DEFAULT_OPENAI_MODEL
  ).trim();
  const maxTokens = parsePositiveInt(
    env[maxTokensEnvName],
    DEFAULT_MAX_TOKENS,
    maxTokensEnvName,
  );
  const timeoutMs = parsePositiveInt(
    env[timeoutEnvName],
    DEFAULT_TIMEOUT_MS,
    timeoutEnvName,
  );
  if (timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new AIError(
      `${timeoutEnvName} fora do intervalo permitido (${MIN_TIMEOUT_MS}..${MAX_TIMEOUT_MS}ms): ${timeoutMs}`,
    );
  }
  const noSuggestions =
    env.AI_NO_SUGGESTIONS === '1' ||
    env.AI_NO_SUGGESTIONS?.toLowerCase() === 'true';

  return {
    apiKey,
    baseUrl,
    model,
    maxTokens,
    timeoutMs,
    noSuggestions,
    apiKeyEnvName,
  };
}

function combineAbortSignals(
  timeoutMs: number,
  signal?: AbortSignal,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (signal.aborted) return signal;
  return AbortSignal.any([timeoutSignal, signal]);
}

function isCallerAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'AbortError' ||
    (error as { code?: unknown }).code === 'abort'
  );
}

function createAbortError(cause?: unknown): AIError {
  return new AIError('Operação cancelada pelo cliente', undefined, {
    code: 'abort',
    retryable: false,
    cause,
  });
}

function classifyFetchFailure(
  displayName: string,
  error: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): AIError {
  if (isCallerAbort(error, signal)) {
    return createAbortError(error);
  }
  const isTimeout = error instanceof Error && error.name === 'TimeoutError';
  const reason = isTimeout
    ? `tempo esgotado após ${timeoutMs}ms`
    : error instanceof Error
      ? error.message
      : 'erro desconhecido';

  return new AIError(
    `Falha ao chamar o provedor ${displayName}: ${reason}`,
    undefined,
    {
      retryable: true,
      code: isTimeout ? 'timeout' : 'network',
      cause: error,
    },
  );
}

async function buildHttpError(
  displayName: string,
  response: Response,
): Promise<AIError> {
  const errorBody = await response.text().catch(() => '');
  const detail = errorBody.trim().slice(0, 300);
  const retryAfter = response.headers.get('retry-after')?.trim() || undefined;
  return new AIError(
    `${displayName} respondeu HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
    response.status,
    retryAfter ? { retryAfter } : undefined,
  );
}

export function createOpenAICompatibleProvider(
  env: NodeJS.ProcessEnv = process.env,
  options: OpenAICompatibleOptions = {},
): AIProvider {
  const providerName = (options.providerName ?? 'openai').trim() || 'openai';
  const displayName =
    (options.displayName ?? providerName).trim() || providerName;
  const config = loadConfig(env, options);

  async function complete(
    messages: ChatMessage[],
    maxTokens: number,
    signal?: AbortSignal,
  ): Promise<string> {
    const combinedSignal = combineAbortSignals(config.timeoutMs, signal);
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          max_tokens: maxTokens,
          stream: false,
        }),
        signal: combinedSignal,
      });
    } catch (error) {
      throw classifyFetchFailure(displayName, error, config.timeoutMs, signal);
    }

    if (!response.ok) {
      throw await buildHttpError(displayName, response);
    }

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
    const combinedSignal = combineAbortSignals(config.timeoutMs, signal);
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          max_tokens: maxTokens,
          stream: true,
        }),
        signal: combinedSignal,
      });
    } catch (error) {
      throw classifyFetchFailure(displayName, error, config.timeoutMs, signal);
    }

    if (!response.ok) {
      throw await buildHttpError(displayName, response);
    }

    if (!response.body) {
      throw new AIError(
        `${displayName} não retornou corpo de stream`,
        undefined,
        {
          retryable: true,
          code: 'empty_stream',
        },
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let streamDone = false;
    let readerDone = false;

    const processLine = async (line: string): Promise<void> => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') {
        streamDone = true;
        return;
      }
      let chunk: ChatCompletionStreamChunk;
      try {
        chunk = JSON.parse(payload) as ChatCompletionStreamChunk;
      } catch {
        return;
      }
      const deltaContent = chunk.choices?.[0]?.delta?.content;
      if (typeof deltaContent !== 'string' || deltaContent === '') return;
      fullContent += deltaContent;
      if (!signal?.aborted) await onDelta?.(deltaContent);
    };

    try {
      while (!streamDone && !readerDone) {
        if (signal?.aborted) {
          throw createAbortError();
        }
        let value: Uint8Array | undefined;
        let done = false;
        try {
          ({ value, done } = await reader.read());
        } catch (error) {
          throw classifyFetchFailure(
            displayName,
            error,
            config.timeoutMs,
            signal,
          );
        }
        readerDone = done;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          if (buffer.length > MAX_SSE_BUFFER_CHARS) {
            throw new AIError(
              `${displayName} excedeu o limite de buffer do stream SSE`,
              undefined,
              {
                retryable: false,
                code: 'stream_buffer_overflow',
              },
            );
          }
          let newlineIndex: number;
          while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            await processLine(line);
            if (streamDone) break;
          }
        }
      }
      buffer += decoder.decode();
      if (!streamDone && buffer.length > 0) await processLine(buffer);
    } catch (error) {
      if (isCallerAbort(error, signal)) {
        throw createAbortError(error);
      }
      throw error;
    } finally {
      if (!readerDone) {
        await reader.cancel().catch(() => undefined);
      }
      reader.releaseLock();
    }

    if (!fullContent.trim()) {
      throw new AIError(`${displayName} retornou stream vazio`, undefined, {
        retryable: true,
        code: 'empty_stream',
      });
    }

    return fullContent;
  }

  async function generateSuggestions(
    prompt: string,
    reply: string,
    template: ResolvedPromptTemplate,
    signal?: AbortSignal,
  ): Promise<Suggestion[] | null> {
    if (config.noSuggestions) return null;
    try {
      const raw = await complete(
        [
          {
            role: 'user',
            content: toSuggestionPrompt(prompt, reply, template),
          },
        ],
        SUGGESTIONS_MAX_TOKENS,
        signal,
      );
      const parsed = extractJsonArray(raw);
      if (!parsed) return [];
      return readSuggestions(parsed);
    } catch (error) {
      if (isCallerAbort(error, signal)) {
        throw createAbortError(error);
      }
      return [];
    }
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
      );
      const signal = input.signal;
      const onDelta = input.onDelta;

      let response: string;
      if (onDelta) {
        response = await completeStream(
          messages,
          config.maxTokens,
          onDelta,
          signal,
        );
      } else {
        response = await complete(messages, config.maxTokens, signal);
      }

      const suggestions = await generateSuggestions(
        input.message,
        response,
        template,
        signal,
      );

      return {
        response,
        suggestions,
      };
    },
  };
}
