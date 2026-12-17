import type { ChatConfig } from '../../models/chat-config.js';
import type { Message } from '../../models/message.js';
import type { Suggestion } from '../../models/suggestion.js';
import {
  AI_PROVIDER_NAMES,
  createProvider,
  type AIProvider,
  type AIProviderName,
} from './provider.js';
import { ProviderRouter } from './provider-router.js';
import type { AIContext } from './context.js';
import { AIError, isAbortError } from './error.js';
import { getMaxResponseChars } from './limits.js';

export { AIError } from './error.js';
export {
  buildContext,
  DEFAULT_CONTEXT_WINDOW,
  withHostContext,
  type AIContext,
  type RelevantMemory,
} from './context.js';
export {
  recuperarMemoriaRelevante,
  injetarMemoriasNoContexto,
  renderizarMemoriasContexto,
  avaliarEAtualizarMemoria,
} from './memory.js';
export {
  AI_PROVIDER_NAMES,
  createProvider,
  type AIProvider,
  type AIProviderName,
  type AIProviderRequest,
  type AIProviderResponse,
  type ChatMessage,
} from './provider.js';
export {
  ProviderRouter,
  DEFAULT_PROVIDER_COOLDOWN_MS,
  MAX_PROVIDER_COOLDOWN_MS,
  type ProviderRouterOptions,
} from './provider-router.js';
export {
  registerPrompt,
  registeredTenants,
  resolvePrompt,
  unregisterPrompt,
} from './prompts.js';

export interface AIRequest {
  message: Message;
  context: AIContext;
  config: ChatConfig;
  tenant?: string;
  onDelta?: (delta: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface AIResponse {
  response: string;
  suggestions: Suggestion[] | null;
}

export type AIStreamRequest = Omit<AIRequest, 'onDelta'>;

export type AIStreamEvent =
  | { type: 'delta'; index: number; text: string }
  | { type: 'done'; result: AIResponse };

interface StreamQueueEntry<T> {
  value: T;
  resolve: () => void;
  reject: (error: unknown) => void;
}

interface StreamQueueWaiter<T> {
  resolve: (result: IteratorResult<T>) => void;
  reject: (error: unknown) => void;
}

function createStreamQueue<T>() {
  let pending: StreamQueueEntry<T> | undefined;
  let waiter: StreamQueueWaiter<T> | undefined;
  let finished = false;
  let failure: unknown;

  return {
    push(value: T): Promise<void> {
      if (finished) {
        return Promise.reject(
          failure ??
            new AIError('O consumidor encerrou o stream', undefined, {
              code: 'abort',
            }),
        );
      }

      if (waiter) {
        const current = waiter;
        waiter = undefined;
        current.resolve({ done: false, value });
        return Promise.resolve();
      }

      if (pending) {
        return Promise.reject(
          new AIError('Contrapressão do stream violada', undefined, {
            code: 'stream_queue_overflow',
          }),
        );
      }

      return new Promise<void>((resolve, reject) => {
        pending = { value, resolve, reject };
      });
    },

    next(): Promise<IteratorResult<T>> {
      if (pending) {
        const current = pending;
        pending = undefined;
        current.resolve();
        return Promise.resolve({ done: false, value: current.value });
      }

      if (finished) {
        return failure === undefined
          ? Promise.resolve({ done: true, value: undefined })
          : Promise.reject(failure);
      }

      return new Promise<IteratorResult<T>>((resolve, reject) => {
        waiter = { resolve, reject };
      });
    },

    finish(error?: unknown): void {
      if (finished) return;
      finished = true;
      failure = error;

      if (error !== undefined && pending) {
        pending.reject(error);
        pending = undefined;
      }

      if (waiter) {
        const current = waiter;
        waiter = undefined;
        if (error === undefined) {
          current.resolve({ done: true, value: undefined });
        } else {
          current.reject(error);
        }
      }
    },
  };
}

function createStreamAbortError(): AIError {
  return new AIError('Geração cancelada pelo consumidor', undefined, {
    code: 'abort',
    retryable: false,
  });
}

function normalizeStreamError(error: unknown, signal?: AbortSignal): AIError {
  if (signal?.aborted || isAbortError(error)) return createStreamAbortError();
  if (error instanceof AIError) return error;
  return new AIError('Falha na geração da resposta da IA', undefined, {
    code: 'provider_error',
    retryable: false,
  });
}

export function parseFallbackProviderNames(
  rawFallbacks: string | undefined,
  primaryName: string,
): AIProviderName[] {
  if (!rawFallbacks || !rawFallbacks.trim()) {
    return [];
  }

  const validNames = new Set<string>(AI_PROVIDER_NAMES);
  const seen = new Set<string>([primaryName]);
  const result: AIProviderName[] = [];

  for (const token of rawFallbacks.split(',')) {
    const name = token.trim();
    if (!name) continue;

    if (!validNames.has(name)) {
      throw new Error(
        `AI_PROVIDER_FALLBACKS contém provedor desconhecido "${name}". Válidos: ${AI_PROVIDER_NAMES.join(', ')}`,
      );
    }

    if (seen.has(name)) continue;
    if (primaryName !== 'echo' && name === 'echo') continue;

    seen.add(name);
    result.push(name as AIProviderName);
  }

  return result;
}

export async function resolveConfiguredProvider(
  env: NodeJS.ProcessEnv = process.env,
): Promise<AIProvider> {
  const primary = await createProvider(env);
  const fallbackNames = parseFallbackProviderNames(
    env.AI_PROVIDER_FALLBACKS,
    primary.name,
  );

  if (fallbackNames.length === 0) {
    return primary;
  }

  const fallbacks: AIProvider[] = [];
  for (const fallbackName of fallbackNames) {
    const fallbackProvider = await createProvider({
      ...env,
      AI_PROVIDER: fallbackName,
    });
    fallbacks.push(fallbackProvider);
  }

  const router = new ProviderRouter({
    primary,
    fallbacks,
  });

  return {
    name: primary.name,
    describe: () => {
      const fallbackLabels = router.getFallbacks().map((p) => p.name);
      return fallbackLabels.length > 0
        ? `${primary.describe()} (fallbacks: ${fallbackLabels.join(' -> ')})`
        : primary.describe();
    },
    respond: (request) => router.respond(request),
    ...(primary.createToolCall
      ? { createToolCall: (request) => primary.createToolCall!(request) }
      : {}),
  };
}

let providerPromise: Promise<AIProvider> | undefined;

export function getProvider(
  env: NodeJS.ProcessEnv = process.env,
): Promise<AIProvider> {
  if (!providerPromise) {
    providerPromise = resolveConfiguredProvider(env).catch((error) => {
      providerPromise = undefined;
      throw error;
    });
  }
  return providerPromise;
}

export async function sendToAI(
  request: AIRequest,
  provider?: AIProvider,
): Promise<AIResponse> {
  if (!request.context.mandatory_guidance?.content) {
    throw new AIError(
      'A orientação integral obrigatória não foi injetada; o provider não será chamado.',
      undefined,
      {
        code: 'mandatory_guidance_missing',
        retryable: false,
      },
    );
  }
  const active = provider ?? (await getProvider());
  return active.respond({
    message: request.message.message,
    context: request.context,
    config: request.config,
    tenant: request.tenant,
    onDelta: request.onDelta,
    signal: request.signal,
  });
}

/**
 * Fluxo pull-based da geração. O provider só avança depois que o consumidor
 * solicita o próximo item; no máximo um fragmento fica aguardando esse pull.
 */
export function streamAI(
  request: AIStreamRequest,
  provider?: AIProvider,
): AsyncGenerator<AIStreamEvent> {
  return streamAIEvents(request, provider);
}

async function* streamAIEvents(
  request: AIStreamRequest,
  provider?: AIProvider,
): AsyncGenerator<AIStreamEvent> {
  if (request.signal?.aborted) throw createStreamAbortError();

  const localController = new AbortController();
  const signal = request.signal
    ? AbortSignal.any([request.signal, localController.signal])
    : localController.signal;
  const queue = createStreamQueue<AIStreamEvent>();
  const maxResponseChars = getMaxResponseChars();
  const fragments: string[] = [];
  let responseChars = 0;
  let index = 0;
  let producerFinished = false;
  let doneDelivered = false;

  const emitDelta = async (text: string): Promise<void> => {
    if (signal.aborted) throw createStreamAbortError();
    if (typeof text !== 'string') {
      throw new AIError('O provider emitiu um fragmento inválido', undefined, {
        code: 'invalid_stream_fragment',
      });
    }

    responseChars += text.length;
    if (responseChars > maxResponseChars) {
      throw new AIError('Resposta excedeu AI_MAX_RESPONSE_CHARS', undefined, {
        code: 'response_too_large',
      });
    }

    fragments.push(text);
    await queue.push({ type: 'delta', index: index++, text });
  };

  const handleAbort = () => queue.finish(createStreamAbortError());
  signal.addEventListener('abort', handleAbort, { once: true });

  const producer = (async () => {
    try {
      const result = await sendToAI(
        {
          ...request,
          onDelta: emitDelta,
          signal,
        },
        provider,
      );

      if (signal.aborted) throw createStreamAbortError();

      let streamedText = fragments.join('');
      if (index === 0 && result.response.length > 0) {
        await emitDelta(result.response);
        streamedText = result.response;
      }

      if (streamedText !== result.response) {
        throw new AIError(
          'O texto acumulado do stream diverge do resultado final',
          undefined,
          { code: 'stream_result_mismatch' },
        );
      }

      await queue.push({ type: 'done', result });
      producerFinished = true;
      queue.finish();
    } catch (error) {
      producerFinished = true;
      queue.finish(normalizeStreamError(error, signal));
    }
  })();

  try {
    while (true) {
      const next = await queue.next();
      if (next.done) return;
      if (next.value.type === 'done') {
        doneDelivered = true;
        signal.removeEventListener('abort', handleAbort);
        yield next.value;
        return;
      }
      yield next.value;
    }
  } finally {
    signal.removeEventListener('abort', handleAbort);
    if (!doneDelivered && !producerFinished && !signal.aborted) {
      localController.abort();
    }
    if (!producerFinished) queue.finish(createStreamAbortError());
    void producer.catch(() => undefined);
  }
}
