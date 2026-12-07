export interface ParsedSseEvent {
  event: string;
  data: string;
  id?: string;
}

function parseFrame(frame: string): ParsedSseEvent | null {
  let event = 'message';
  let id: string | undefined;
  const data: string[] = [];
  const lines = frame.split(/\r\n|\r|\n/);

  for (const [index, rawLine] of lines.entries()) {
    const line = index === 0 ? rawLine.replace(/^\uFEFF/, '') : rawLine;
    if (!line || line.startsWith(':')) continue;

    const separator = line.indexOf(':');
    const field = separator < 0 ? line : line.slice(0, separator);
    const value =
      separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '');

    if (field === 'event') event = value;
    if (field === 'data') data.push(value);
    if (field === 'id' && !value.includes('\0')) id = value;
  }

  return data.length > 0
    ? { event, data: data.join('\n'), ...(id === undefined ? {} : { id }) }
    : null;
}

function findFrameBoundary(
  value: string,
): { start: number; end: number } | null {
  for (let index = 0; index < value.length; index += 1) {
    const first = value[index];
    if (first !== '\r' && first !== '\n') continue;
    if (first === '\r' && index + 1 === value.length) return null;

    const firstEnd =
      first === '\r' && value[index + 1] === '\n' ? index + 2 : index + 1;
    if (firstEnd >= value.length) return null;

    const second = value[firstEnd];
    if (second !== '\r' && second !== '\n') continue;
    if (second === '\r' && firstEnd + 1 === value.length) return null;

    const end =
      second === '\r' && value[firstEnd + 1] === '\n'
        ? firstEnd + 2
        : firstEnd + 1;
    return { start: index, end };
  }
  return null;
}

export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<ParsedSseEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const abortRead = () => {
    void reader.cancel(signal?.reason).catch(() => undefined);
  };
  signal?.addEventListener('abort', abortRead, { once: true });

  try {
    while (true) {
      if (signal?.aborted) {
        throw signal.reason instanceof Error
          ? signal.reason
          : new DOMException('Leitura SSE cancelada', 'AbortError');
      }

      const { value, done } = await reader.read();
      if (signal?.aborted) {
        throw signal.reason instanceof Error
          ? signal.reason
          : new DOMException('Leitura SSE cancelada', 'AbortError');
      }
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary = findFrameBoundary(buffer);
      while (boundary) {
        const frame = buffer.slice(0, boundary.start);
        buffer = buffer.slice(boundary.end);
        if (signal?.aborted) {
          throw signal.reason instanceof Error
            ? signal.reason
            : new DOMException('Leitura SSE cancelada', 'AbortError');
        }
        const parsed = parseFrame(frame);
        if (parsed) yield parsed;
        boundary = findFrameBoundary(buffer);
      }
    }

    decoder.decode();
  } finally {
    signal?.removeEventListener('abort', abortRead);
    try {
      await reader.cancel();
    } catch {
      // O fetch pode já ter cancelado o stream quando o AbortSignal dispara.
    }
    reader.releaseLock();
  }
}
