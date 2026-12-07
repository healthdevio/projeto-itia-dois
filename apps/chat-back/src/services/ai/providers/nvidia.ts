import {
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from '../../../models/chat-config.js';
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
import type { ResolvedPromptTemplate } from '../../../models/prompt-template.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
  ChatMessage,
} from '../provider.js';

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const DEFAULT_MAX_TOKENS = 1024;
const DEFAULT_TIMEOUT_MS = 300_000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 600_000;
const SUGGESTIONS_MAX_TOKENS = 300;

interface NvidiaConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  noSuggestions: boolean;
}

interface ChatCompletionStreamChunk {
  choices?: Array<{
    delta?: { content?: string | null };
    message?: { content?: string | null };
  }>;
}

function loadConfig(env: NodeJS.ProcessEnv): NvidiaConfig {
  const apiKey = (env.NVIDIA_API_KEY ?? '').trim();
  const baseUrl = (env.NVIDIA_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = (env.NVIDIA_MODEL || DEFAULT_MODEL).trim();
  const maxTokens = parsePositiveInt(
    env.NVIDIA_MAX_TOKENS,
    DEFAULT_MAX_TOKENS,
    'NVIDIA_MAX_TOKENS',
  );
  const timeoutMs = parsePositiveInt(
    env.NVIDIA_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
    'NVIDIA_TIMEOUT_MS',
  );
  if (timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new AIError(
      `NVIDIA_TIMEOUT_MS fora do intervalo permitido (${MIN_TIMEOUT_MS}..${MAX_TIMEOUT_MS}ms): ${timeoutMs}`,
    );
  }
  const noSuggestions =
    env.AI_NO_SUGGESTIONS === '1' ||
    env.AI_NO_SUGGESTIONS?.toLowerCase() === 'true';

  return { apiKey, baseUrl, model, maxTokens, timeoutMs, noSuggestions };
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

function combineAbortSignals(
  timeoutMs: number,
  signal?: AbortSignal,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (signal.aborted) return signal;
  return AbortSignal.any([timeoutSignal, signal]);
}

export function createNvidiaProvider(
  env: NodeJS.ProcessEnv = process.env,
): AIProvider {
  const config = loadConfig(env);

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
      if (
        signal?.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        const abortError = new Error('Operação cancelada pelo cliente');
        abortError.name = 'AbortError';
        throw abortError;
      }
      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? `tempo esgotado após ${config.timeoutMs}ms`
          : error instanceof Error
            ? error.message
            : 'erro desconhecido';
      throw new AIError(`Falha ao chamar a Nvidia: ${reason}`);
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const detail = errorBody.trim().slice(0, 300);
      throw new AIError(
        `Nvidia respondeu HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }

    const data = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    } | null;
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new AIError('Nvidia retornou resposta vazia');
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
      if (
        signal?.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        const abortError = new Error('Operação cancelada pelo cliente');
        abortError.name = 'AbortError';
        throw abortError;
      }
      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? `tempo esgotado após ${config.timeoutMs}ms`
          : error instanceof Error
            ? error.message
            : 'erro desconhecido';
      throw new Error(`Falha ao chamar a Nvidia: ${reason}`);
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const detail = errorBody.trim().slice(0, 300);
      throw new Error(
        `Nvidia respondeu HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }

    if (!response.body) {
      throw new Error('Nvidia não retornou corpo de stream');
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
        // Linhas de dados malformadas do stream são ignoradas.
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
          await reader.cancel().catch(() => undefined);
          const error = new Error('Operação cancelada pelo cliente');
          error.name = 'AbortError';
          throw error;
        }
        const { value, done } = await reader.read();
        readerDone = done;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          // Processa linhas completas terminadas por newline.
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
      await reader.cancel().catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }

    if (!fullContent.trim()) {
      throw new Error('Nvidia retornou stream vazio');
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
      if (
        signal?.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        throw error;
      }
      return [];
    }
  }

  return {
    name: 'nvidia',
    describe: () => `modelo ${config.model} em ${config.baseUrl}`,
    async respond(input: AIProviderRequest): Promise<AIProviderResponse> {
      if (!config.apiKey) {
        throw new AIError('NVIDIA_API_KEY não configurada');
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
