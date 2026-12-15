import {
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from '../../../models/chat-config.js';
import { AIError } from '../error.js';
import { toChatMessages } from '../prompt.js';
import { resolvePrompt } from '../prompts.js';
import {
  assertDeploymentContextBudget,
  getMaxResponseChars,
  getStreamIdleTimeoutMs,
  type DeploymentContextBudget,
  type ReasoningTransport,
} from '../limits.js';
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

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_MAX_TOKENS = 16_384;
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
  reasoningTransport?: ReasoningTransport;
}

interface OpenAICompatibleConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  streamIdleTimeoutMs: number;
  maxResponseChars: number;
  ignoreConfig: boolean;
  noSuggestions: boolean;
  apiKeyEnvName: string;
}

interface ChatCompletionStreamChunk {
  choices?: Array<{
    finish_reason?: string | null;
    index?: number;
    delta?: { content?: string | null };
    message?: { content?: string | null };
  }>;
  usage?: unknown;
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
  const ignoreConfig = env.AI_IGNORE_CONFIG === '1';

  return {
    apiKey,
    baseUrl,
    model,
    maxTokens,
    timeoutMs,
    streamIdleTimeoutMs: getStreamIdleTimeoutMs(env),
    maxResponseChars: getMaxResponseChars(env),
    ignoreConfig,
    noSuggestions,
    apiKeyEnvName,
  };
}

interface RequestSignals {
  signal: AbortSignal;
  timeoutSignal: AbortSignal;
}

function combineAbortSignals(
  timeoutMs: number,
  signal?: AbortSignal,
): RequestSignals {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return { signal: timeoutSignal, timeoutSignal };
  if (signal.aborted) return { signal, timeoutSignal };
  return { signal: AbortSignal.any([timeoutSignal, signal]), timeoutSignal };
}

function isCallerAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    !!error &&
    typeof error === 'object' &&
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
  timeoutSignal?: AbortSignal,
): AIError {
  if (isCallerAbort(error, signal)) {
    return createAbortError(error);
  }
  const isTimeout =
    timeoutSignal?.aborted === true ||
    (error instanceof Error && error.name === 'TimeoutError');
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
  await response.body?.cancel().catch(() => undefined);
  const retryAfter = response.headers.get('retry-after')?.trim() || undefined;
  return new AIError(
    `${displayName} respondeu HTTP ${response.status}`,
    response.status,
    retryAfter ? { retryAfter } : undefined,
  );
}

function findSseFrameEnd(value: string): { start: number; end: number } | null {
  let previousLineStart = -1;
  let previousLineEnd = -1;

  for (let index = 0; index < value.length;) {
    const character = value[index];
    if (character !== '\r' && character !== '\n') {
      previousLineStart = -1;
      previousLineEnd = -1;
      index += 1;
      continue;
    }

    if (character === '\r' && index + 1 === value.length) return null;
    const end =
      character === '\r' && value[index + 1] === '\n' ? index + 2 : index + 1;
    if (previousLineEnd === index) {
      return { start: previousLineStart, end };
    }
    previousLineStart = index;
    previousLineEnd = end;
    index = end;
  }

  return null;
}

export function createOpenAICompatibleProvider(
  env: NodeJS.ProcessEnv = process.env,
  options: OpenAICompatibleOptions = {},
): AIProvider {
  const providerName = (options.providerName ?? 'openai').trim() || 'openai';
  const displayName =
    (options.displayName ?? providerName).trim() || providerName;
  const contextEnvPrefix = (options.envPrefix ?? 'OPENAI').trim();
  const reasoningTransport = options.reasoningTransport ?? 'unsupported';
  const config = loadConfig(env, options);

  function deploymentBudget(
    messages: ChatMessage[],
    maxTokens: number,
  ): DeploymentContextBudget {
    return assertDeploymentContextBudget(
      messages,
      env,
      contextEnvPrefix,
      maxTokens,
      reasoningTransport,
    );
  }

  function reasoningFields(
    budget: DeploymentContextBudget,
  ): Record<string, unknown> {
    if (reasoningTransport !== 'nvidia-chat-template') return {};
    return {
      chat_template_kwargs: {
        enable_thinking: budget.reasoningMode === 'enabled',
      },
      ...(budget.reasoningMode === 'enabled'
        ? { reasoning_budget: budget.reasoningBudget }
        : {}),
    };
  }

  async function requestCompletion(
    messages: ChatMessage[],
    maxTokens: number,
    stream: boolean,
    signal?: AbortSignal,
  ): Promise<Response> {
    const budget = deploymentBudget(messages, maxTokens);
    const { combinedSignal } = combineAbortSignals(config.timeoutMs, signal);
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
          ...reasoningFields(budget),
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
    const budget = deploymentBudget(messages, maxTokens);
    const requestSignals = combineAbortSignals(config.timeoutMs, signal);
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
          ...reasoningFields(budget),
          stream: true,
        }),
        signal: requestSignals.signal,
      });
    } catch (error) {
      throw classifyFetchFailure(
        displayName,
        error,
        config.timeoutMs,
        signal,
        requestSignals.timeoutSignal,
      );
    }

    if (!response.ok) {
      throw await buildHttpError(displayName, response);
    }

    if (!response.body) {
      throw new AIError(
        `${displayName} retornou corpo de stream vazio`,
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
    const contentParts: string[] = [];
    let responseChars = 0;
    let streamDone = false;
    let readerDone = false;
    let finishReasonSeen = false;

    const processFrame = async (frame: string): Promise<void> => {
      const data: string[] = [];
      for (const line of frame.split(/\r\n|\r|\n/)) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        }
      }
      if (data.length === 0) return;

      const payload = data.join('\n').trim();
      if (payload === '[DONE]') {
        streamDone = true;
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(payload) as unknown;
      } catch {
        // Compatibilidade com provedores que encerram cada linha data: sem
        // a linha vazia exigida pelo formato SSE.
        if (data.length > 1) {
          const individualPayloads = data.map((item) => item.trim());
          if (
            individualPayloads.every(
              (item) => item === '[DONE]' || isJsonObject(item),
            )
          ) {
            for (const item of individualPayloads) {
              await processFrame(`data: ${item}`);
              if (streamDone) break;
            }
            return;
          }
        }
        throw new AIError(
          `${displayName} retornou JSON de stream inválido`,
          undefined,
          {
            retryable: false,
            code: 'invalid_stream_payload',
          },
        );
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new AIError(
          `${displayName} retornou evento de stream inválido`,
          undefined,
          {
            retryable: false,
            code: 'invalid_stream_payload',
          },
        );
      }

      const chunk = parsed as ChatCompletionStreamChunk;
      if (chunk.choices === undefined && chunk.usage !== undefined) return;
      if (!Array.isArray(chunk.choices)) {
        throw new AIError(
          `${displayName} retornou escolhas de stream inválidas`,
          undefined,
          {
            retryable: false,
            code: 'invalid_stream_payload',
          },
        );
      }
      if (chunk.choices.length === 0) return;

      const choice = chunk.choices[0];
      if (!choice || typeof choice !== 'object') {
        throw new AIError(
          `${displayName} retornou escolha de stream inválida`,
          undefined,
          {
            retryable: false,
            code: 'invalid_stream_payload',
          },
        );
      }

      const finishReason = choice.finish_reason;
      if (
        finishReason !== undefined &&
        finishReason !== null &&
        typeof finishReason !== 'string'
      ) {
        throw new AIError(
          `${displayName} retornou finish_reason inválido`,
          undefined,
          {
            retryable: false,
            code: 'invalid_stream_payload',
          },
        );
      }

      const deltaContent = choice.delta?.content;
      if (
        deltaContent !== undefined &&
        deltaContent !== null &&
        typeof deltaContent !== 'string'
      ) {
        throw new AIError(`${displayName} retornou delta inválido`, undefined, {
          retryable: false,
          code: 'invalid_stream_payload',
        });
      }
      if (finishReasonSeen && deltaContent) {
        throw new AIError(
          `${displayName} enviou conteúdo após finish_reason`,
          undefined,
          {
            retryable: false,
            code: 'content_after_finish',
          },
        );
      }

      if (typeof deltaContent === 'string' && deltaContent.length > 0) {
        responseChars += deltaContent.length;
        if (responseChars > config.maxResponseChars) {
          throw new AIError(
            'Resposta excedeu AI_MAX_RESPONSE_CHARS',
            undefined,
            {
              retryable: false,
              code: 'response_too_large',
            },
          );
        }
        contentParts.push(deltaContent);
        if (requestSignals.signal.aborted) {
          throw createAbortError();
        }
        await onDelta?.(deltaContent);
      }

      if (typeof finishReason === 'string' && finishReason.length > 0) {
        finishReasonSeen = true;
      }
    };

    const readWithIdleTimeout = async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let idleError: AIError | undefined;
      const idleTimeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          idleError = new AIError(
            `Stream do ${displayName} excedeu o tempo de inatividade`,
            undefined,
            { retryable: true, code: 'idle_timeout' },
          );
          reject(idleError);
          void reader.cancel(idleError).catch(() => undefined);
        }, config.streamIdleTimeoutMs);
      });

      try {
        const result = await Promise.race([reader.read(), idleTimeout]);
        if (idleError) throw idleError;
        return result;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const cancelOnAbort = () => {
      void reader.cancel().catch(() => undefined);
    };
    requestSignals.signal.addEventListener('abort', cancelOnAbort, {
      once: true,
    });

    try {
      while (!streamDone && !readerDone) {
        if (signal?.aborted) throw createAbortError();

        let value: Uint8Array | undefined;
        try {
          const read = await readWithIdleTimeout();
          value = read.value;
          readerDone = read.done;
        } catch (error) {
          if (signal?.aborted) throw createAbortError(error);
          if (requestSignals.timeoutSignal.aborted) {
            throw new AIError(
              `Tempo limite de ${config.timeoutMs}ms excedido`,
              undefined,
              {
                retryable: true,
                code: 'timeout',
              },
            );
          }
          if (error instanceof AIError) throw error;
          throw classifyFetchFailure(
            displayName,
            error,
            config.timeoutMs,
            signal,
            requestSignals.timeoutSignal,
          );
        }

        if (value) {
          buffer += decoder.decode(value, { stream: true });
          let boundary = findSseFrameEnd(buffer);
          while (boundary) {
            const frame = buffer.slice(0, boundary.start);
            buffer = buffer.slice(boundary.end);
            await processFrame(frame);
            if (streamDone) break;
            boundary = findSseFrameEnd(buffer);
          }
          if (buffer.length > MAX_SSE_BUFFER_CHARS) {
            throw new AIError(
              `${displayName} excedeu o limite de buffer do stream`,
              undefined,
              {
                retryable: false,
                code: 'stream_buffer_overflow',
              },
            );
          }
        }
      }

      buffer += decoder.decode();
      if (!streamDone && buffer.length > 0) {
        await processFrame(buffer);
      }
      if (!streamDone) {
        throw new AIError(
          `${displayName} encerrou o stream antes de [DONE]`,
          undefined,
          {
            retryable: true,
            code: 'stream_incomplete',
          },
        );
      }
    } catch (error) {
      if (signal?.aborted) throw createAbortError(error);
      throw error;
    } finally {
      requestSignals.signal.removeEventListener('abort', cancelOnAbort);
      if (!readerDone) await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }

    const fullContent = contentParts.join('');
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
    mandatoryGuidance: string,
    signal?: AbortSignal,
  ): Promise<Suggestion[] | null> {
    if (config.noSuggestions) return null;
    try {
      const raw = await complete(
        [
          { role: 'system', content: mandatoryGuidance },
          {
            role: 'user',
            content: toSuggestionPrompt(reply, prompt, template),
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
        input.context.mandatory_guidance!.content,
        signal,
      );

      return { response, suggestions };
    },
  };
}
