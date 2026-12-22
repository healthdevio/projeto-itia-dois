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
export function widgetScope() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (!params.has('agentId')) return null;
  const agent = params.get('agentId'),
    origin = parentOrigin(),
    system = params.get('system');
  if (
    !agent ||
    !system ||
    !origin ||
    !origin.startsWith('https://') ||
    window.location.protocol !== 'https:' ||
    window.top !== window.parent
  )
    throw Error('Abra o widget diretamente pelo sistema autorizado via HTTPS.');
  return { agent, origin, system };
}
export function reportWidget(step: string, state: 'ok' | 'error' | 'warning') {
  const scope = widgetScope();
  if (scope)
    window.parent.postMessage(
      { type: 'omnia:diagnostic', step, state },
      scope.origin,
    );
}
export async function widgetRequest(
  url: RequestInfo | URL,
  init: RequestInit | undefined,
  send: typeof fetch,
) {
  const scope = widgetScope();
  if (
    !scope ||
    new URL(
      url instanceof Request ? url.url : String(url),
      window.location.href,
    ).origin !== window.location.origin
  )
    throw Error('Destino inválido.');
  const headers = new Headers(init?.headers);
  const token = await requestCredential(scope.origin, init?.signal).catch(
    () => {
      reportWidget('token', 'error');
      throw Error('Sua sessão está indisponível. Entre novamente no sistema.');
    },
  );
  headers.set('X-Omnia-Tenant-Token', token);
  headers.set('X-Omnia-Agent-Id', scope.agent);
  headers.set('X-Omnia-System', scope.system);
  headers.set('X-Omnia-Parent-Origin', scope.origin);
  const response = await send(url, {
    ...init,
    headers,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  }).catch(() => {
    reportWidget('api', 'error');
    throw Error('Não foi possível conectar ao serviço Omnia.');
  });
  if (response.status === 401 || response.status === 403) {
    reportWidget('token', 'error');
    reportWidget('agent', 'warning');
    throw Error(
      'Credencial rejeitada. Confira a sessão, o domínio e o agente configurado.',
    );
  }
  reportWidget('api', response.ok ? 'ok' : 'error');
  return response;
}
