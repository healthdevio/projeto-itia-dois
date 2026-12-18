export function parentOrigin() {
  if (typeof window === 'undefined' || window.parent === window) return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('embed') !== '1' || !params.has('system')) return null;
  const origin = params.get('parentOrigin');
  if (!origin || new URL(origin).origin !== origin || !/^https?:/.test(origin))
    throw new Error('Invalid parent origin');
  return origin;
}

export function requestCredential(
  origin: string,
  signal?: AbortSignal | null,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(fail, 5000);
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      signal?.removeEventListener('abort', fail);
    }
    function fail() {
      cleanup();
      reject(new Error('Embed authentication unavailable'));
    }
    function receive(event: MessageEvent) {
      if (
        event.source !== window.parent ||
        event.origin !== origin ||
        event.data?.type !== 'omnia:credential' ||
        event.data.id !== id
      )
        return;
      const token = event.data.token;
      if (
        typeof token !== 'string' ||
        !/^v2\.[A-Za-z0-9_-]{1,2048}\.[A-Za-z0-9_-]{43}$/.test(token)
      )
        return fail();
      cleanup();
      resolve(token);
    }
    if (signal?.aborted) return fail();
    signal?.addEventListener('abort', fail);
    window.addEventListener('message', receive);
    window.parent.postMessage({ type: 'omnia:request', id }, origin);
  });
}
