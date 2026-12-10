export type SseDiagnosticName =
  | 'sse.open.requested'
  | 'sse.open.response_received'
  | 'sse.event.received'
  | 'sse.connection_opened.parsed'
  | 'sse.connection_id.validated'
  | 'sse.post.requested'
  | 'sse.post.response_received'
  | 'sse.open.timeout'
  | 'sse.open.failed'
  | 'sse.post.failed'
  | 'sse.stream.failed';

export interface SseDiagnostic {
  event: SseDiagnosticName;
  requestId: string;
  elapsedMs: number;
  stageMs?: number;
  status?: number;
  connectionIdLength?: number;
  eventName?: string;
  requestIdMatched?: boolean;
  errorName?: string;
}

export type SseDiagnosticReporter = ReturnType<
  typeof createSseDiagnosticReporter
>;

export function createSseDiagnosticReporter(
  onSseDiagnostic?: (event: SseDiagnostic) => void,
) {
  const debugSse =
    onSseDiagnostic !== undefined ||
    (typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('sse-debug') === '1');
  function diagnose(
    event: SseDiagnosticName,
    requestId: string,
    startedAt: number,
    stageStartedAt: number,
    details: Omit<
      Partial<SseDiagnostic>,
      'event' | 'requestId' | 'elapsedMs' | 'stageMs'
    > = {},
  ): void {
    if (!debugSse) return;
    const record: SseDiagnostic = {
      event,
      requestId,
      elapsedMs: Math.round(performance.now() - startedAt),
      stageMs: Math.round(performance.now() - stageStartedAt),
      ...details,
    };
    onSseDiagnostic?.(record);
    if (!onSseDiagnostic) console.info('[Chat Omnia SSE]', record);
  }

  function errorName(error: unknown): string {
    return error instanceof Error ? error.name : 'UnknownError';
  }

  return { diagnose, errorName };
}
