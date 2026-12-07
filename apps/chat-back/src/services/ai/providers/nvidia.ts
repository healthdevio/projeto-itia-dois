import { readSuggestions } from '../../../models/suggestion.js';
import { formatChatConfig } from '../../../models/chat-config.js';
import { AIError } from '../error.js';
import { resolvePrompt } from '../prompts.js';
import {
  extractJsonArray,
  toChatMessages,
  toSuggestionPrompt,
} from '../prompt.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
  ChatMessage,
} from '../provider.js';
const DEFAULT_TIMEOUT_MS = 300000;
const DEFAULT_MAX_TOKENS = 400;
const SUGGESTION_MAX_TOKENS = 200;
interface Completion {
  choices?: {
    message?: {
      content?: string;
    };
    delta?: {
      content?: string;
    };
  }[];
}
interface NvidiaConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  maxTokens: number;
  ignoreConfig: boolean;
  noSuggestions: boolean;
}
function loadConfig(env: NodeJS.ProcessEnv): NvidiaConfig {
  const apiKey = env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    throw new AIError(
      'NVIDIA_API_KEY não definida. Crie uma chave em https://build.nvidia.com, ou rode com AI_PROVIDER=echo para testar sem gastar cota.',
    );
  }
  return {
    baseUrl:
      env.NVIDIA_BASE_URL?.replace(/\/+$/, '') ??
      'https://integrate.api.nvidia.com/v1',
    model: env.NVIDIA_MODEL ?? 'nvidia/nemotron-3.5-lightning-30b-a3b',
    apiKey,
    timeoutMs: Number(env.NVIDIA_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS),
    maxTokens: Number(env.NVIDIA_MAX_TOKENS ?? DEFAULT_MAX_TOKENS),
    ignoreConfig: env.AI_IGNORE_CONFIG === '1',
    noSuggestions: env.AI_NO_SUGGESTIONS === '1',
  };
}
export function createNvidiaProvider(
  env: NodeJS.ProcessEnv = process.env,
): AIProvider {
  const config = loadConfig(env);
  async function complete(
    messages: ChatMessage[],
    maxTokens: number,
  ): Promise<string> {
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
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    } catch (error) {
      const reason =
        error instanceof Error && error.name === 'TimeoutError'
          ? `tempo esgotado após ${config.timeoutMs}ms`
          : error instanceof Error
            ? error.message
            : 'erro desconhecido';
      throw new AIError(`Falha ao chamar a Nvidia: ${reason}`);
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new AIError(
        `NVIDIA ${response.status}: ${detail.slice(0, 500)}`,
        response.status,
      );
    }
    let body: Completion;
    try {
      body = (await response.json()) as Completion;
    } catch {
      throw new AIError('NVIDIA respondeu sem corpo JSON.');
    }
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      throw new AIError('NVIDIA respondeu sem choices[0].message.content');
    }
    return content.trim();
  }

  /**
   * Chamada streaming (SSE da NVIDIA).
   * Lê o corpo da resposta como `ReadableStream<Uint8Array>` e emite cada
   * fragmento de `choices[0].delta.content` via `onDelta` à medida que chega.
   * Acumula o conteúdo completo para persistência posterior.
   */
  async function completeStream(
    messages: ChatMessage[],
    maxTokens: number,
    onDelta?: (delta: string) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<string> {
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
        signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw error;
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
      const detail = await response.text().catch(() => '');
      throw new Error(`NVIDIA ${response.status}: ${detail.slice(0, 500)}`);
    }

    const body = response.body;
    if (!body) {
      throw new Error('NVIDIA respondeu sem corpo de streaming.');
    }

    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullResponse = '';
    let done = false;

    const processLine = async (line: string): Promise<void> => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) return;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') {
        done = true;
        return;
      }
      let chunk: Completion;
      try {
        chunk = JSON.parse(payload) as Completion;
      } catch {
        // Linhas de dados malformadas do stream são ignoradas.
        return;
      }
      const deltaContent = chunk.choices?.[0]?.delta?.content;
      if (typeof deltaContent !== 'string' || deltaContent === '') return;
      fullResponse += deltaContent;
      if (!signal?.aborted) await onDelta?.(deltaContent);
    };

    try {
      while (!done) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => undefined);
          const error = new Error('Operação cancelada pelo cliente');
          error.name = 'AbortError';
          throw error;
        }
        const { value, done: readerDone } = await reader.read();
        done = readerDone;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          // Processa linhas completas terminadas por newline.
          let newlineIndex: number;
          while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            await processLine(line);
            if (done) break;
          }
        }
      }
      buffer += decoder.decode();
      if (!done && buffer.length > 0) await processLine(buffer);
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }

    if (signal?.aborted) {
      const error = new Error('Operação cancelada pelo cliente');
      error.name = 'AbortError';
      throw error;
    }

    if (fullResponse.trim() === '') {
      throw new Error('NVIDIA não retornou conteúdo no stream.');
    }

    return fullResponse;
  }

  async function suggest(
    reply: string,
    ask: string,
    tenant?: string,
  ): Promise<unknown[] | null> {
    const template = resolvePrompt(tenant);
    const raw = await complete(
      [
        { role: 'system', content: template.suggestionsSystem },
        {
          role: 'user',
          content: toSuggestionPrompt(reply, ask, template),
        },
      ],
      SUGGESTION_MAX_TOKENS,
    );
    return extractJsonArray(raw);
  }
  return {
    name: 'nvidia',
    describe: () => `${config.model} (teto de ${config.timeoutMs}ms)`,
    async respond({
      message,
      context,
      config: chatConfig,
      tenant,
      onDelta,
      signal,
    }: AIProviderRequest): Promise<AIProviderResponse> {
      const started = Date.now();
      const template = resolvePrompt(tenant);
      const messages = toChatMessages(
        message,
        context,
        chatConfig,
        template,
        config.ignoreConfig,
      );

      let response: string;
      if (onDelta) {
        response = await completeStream(
          messages,
          config.maxTokens,
          onDelta,
          signal,
        );
      } else {
        response = await complete(messages, config.maxTokens);
      }

      let suggestions: AIProviderResponse['suggestions'] = null;
      if (!config.noSuggestions && !signal?.aborted) {
        try {
          const raw = await suggest(response, message, tenant);
          suggestions = raw === null ? null : readSuggestions(raw);
        } catch (error) {
          console.warn(
            `[Nvidia] sem sugestões: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      console.log(
        `[Nvidia] ${context.conversation_id} · ` +
          `tenant ${tenant ?? 'default'} · ` +
          `${context.previous_messages.length} mensagens de contexto · ` +
          `${context.history_ids.length} conversas anteriores · ` +
          `config ${formatChatConfig(chatConfig)}` +
          `${config.ignoreConfig ? ' (ignorado)' : ''} · ` +
          `${Date.now() - started}ms · ` +
          `${suggestions === null ? 'sem sugestões' : `${suggestions.length} sugestões`}`,
      );
      return { response, suggestions };
    },
  };
}
