import { AIError } from '../../error.js';
import { createAbortError, isCallerAbort } from './http-errors.js';

const MAX_SSE_BUFFER_CHARS = 256 * 1024;

interface ChatCompletionStreamChunk {
  error?: {
    message?: string;
    code?: string | number;
    status?: number;
  };
  usage?: unknown;
  choices?: Array<{
    delta?: { content?: string | null };
    message?: { content?: string | null };
  }>;
}

export async function readChatCompletionStream(
  response: Response,
  displayName: string,
  timeoutMs: number,
  onDelta?: (delta: string) => void | Promise<void>,
  signal?: AbortSignal,
): Promise<string> {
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

  const invalidPayload = () =>
    new AIError(
      `${displayName} retornou evento de stream inválido`,
      undefined,
      {
        retryable: false,
        code: 'invalid_stream_payload',
      },
    );

  const readWithIdleTimeout = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idleTimeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new AIError(
          `Stream do ${displayName} excedeu o tempo de inatividade`,
          undefined,
          { retryable: true, code: 'idle_timeout' },
        );
        reject(error);
        void reader.cancel(error).catch(() => undefined);
      }, timeoutMs);
    });

    try {
      return await Promise.race([reader.read(), idleTimeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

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
      throw invalidPayload();
    }

    if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) {
      throw invalidPayload();
    }

    if (chunk.error) {
      const status =
        typeof chunk.error.status === 'number' ? chunk.error.status : undefined;
      const detail = chunk.error.message?.trim() || 'erro no stream SSE';
      throw new AIError(`${displayName}: ${detail}`, status, {
        code:
          chunk.error.code !== undefined
            ? String(chunk.error.code)
            : 'stream_error',
      });
    }

    if (chunk.choices === undefined && chunk.usage !== undefined) return;
    if (!Array.isArray(chunk.choices)) throw invalidPayload();
    if (chunk.choices.length === 0) return;

    const choice = chunk.choices[0];
    if (!choice || typeof choice !== 'object' || Array.isArray(choice)) {
      throw invalidPayload();
    }
    const delta = choice.delta;
    if (delta !== undefined && delta !== null && typeof delta !== 'object') {
      throw invalidPayload();
    }

    const deltaContent = delta?.content;
    if (
      deltaContent !== undefined &&
      deltaContent !== null &&
      typeof deltaContent !== 'string'
    ) {
      throw invalidPayload();
    }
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
        ({ value, done } = await readWithIdleTimeout());
      } catch (error) {
        if (isCallerAbort(error, signal)) {
          throw createAbortError(error);
        }
        if (error instanceof AIError && error.code === 'idle_timeout') {
          throw error;
        }
        const isTimeout =
          error instanceof Error && error.name === 'TimeoutError';
        const reason = isTimeout
          ? `tempo esgotado após ${timeoutMs}ms`
          : error instanceof Error
            ? error.message
            : 'erro desconhecido';
        throw new AIError(
          `Falha ao ler stream do provedor ${displayName}: ${reason}`,
          undefined,
          {
            retryable: true,
            code: isTimeout ? 'timeout' : 'network',
            cause: error,
          },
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
