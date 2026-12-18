import { isIPv4, isIPv6 } from 'node:net';
import { lookup } from 'node:dns/promises';
import {
  HOST_INTEGRATION_CONTRACT_VERSION,
  HostIntegrationError,
  type HostContextRequest,
  type HostConversationContext,
  type HostIntegration,
  type HostToolExecutionRequest,
  type HostToolOutput,
} from '../../models/host-integration.js';
import {
  DEFAULT_HOST_CONTEXT_LIMITS,
  positiveInteger,
} from './host-context.config.js';
import { DEFAULT_HOST_EXECUTION_LIMITS } from './host-execution.config.js';

const CONTEXT_PATH = '/api/omnia/context';
const EXECUTE_PATH = '/api/omnia/tools/execute';
export interface HostHttpConfig {
  baseUrl: URL;
  apiKey: string;
  maxResponseBytes: number;
  allowedInternalHosts: ReadonlySet<string>;
}

export function loadHostHttpConfig(
  env: NodeJS.ProcessEnv = process.env,
): HostHttpConfig {
  const rawUrl = env.HOST_HTTP_BASE_URL?.trim();
  const apiKey = env.HOST_HTTP_API_KEY?.trim() ?? '';
  if (!rawUrl || !apiKey) {
    throw new Error(
      'HOST_ADAPTER=http exige HOST_HTTP_BASE_URL e HOST_HTTP_API_KEY.',
    );
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    throw new Error('HOST_HTTP_BASE_URL deve ser uma URL absoluta.');
  }
  if (
    !['https:', 'http:'].includes(baseUrl.protocol) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error(
      'HOST_HTTP_BASE_URL aceita somente HTTP(S), sem credenciais, query ou fragmento.',
    );
  }
  if (
    baseUrl.protocol === 'http:' &&
    (env.NODE_ENV === 'production' ||
      (!isLoopback(baseUrl.hostname) && env.HOST_HTTP_ALLOW_INSECURE !== '1'))
  ) {
    throw new Error(
      'HOST_HTTP_BASE_URL deve usar HTTPS; HTTP remoto só é permitido em desenvolvimento com HOST_HTTP_ALLOW_INSECURE=1.',
    );
  }
  const rawAllowedPorts = (env.HOST_HTTP_ALLOWED_PORTS ?? '')
    .split(',')
    .map((port) => port.trim())
    .filter(Boolean);
  const explicitPorts = new Set(rawAllowedPorts.map(Number));
  const port = Number(
    baseUrl.port || (baseUrl.protocol === 'https:' ? 443 : 80),
  );
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    [...explicitPorts].some(
      (allowed) => !Number.isInteger(allowed) || allowed < 1 || allowed > 65535,
    ) ||
    (env.NODE_ENV === 'production' && port !== 443 && !explicitPorts.has(port))
  ) {
    throw new Error('A porta do HOST HTTP não está autorizada.');
  }
  if (env.NODE_ENV === 'production' && apiKey.length < 32) {
    throw new Error(
      'HOST_HTTP_API_KEY deve ter ao menos 32 caracteres em produção.',
    );
  }
  baseUrl.pathname = baseUrl.pathname.replace(/\/+$/, '');

  const maxResponseBytes = positiveInteger(
    env,
    'HOST_HTTP_MAX_RESPONSE_BYTES',
    Math.max(
      DEFAULT_HOST_CONTEXT_LIMITS.maxPayloadBytes,
      DEFAULT_HOST_EXECUTION_LIMITS.maxOutputBytes,
    ),
  );
  const allowedInternalHosts = new Set(
    (env.HOST_HTTP_ALLOWED_INTERNAL_HOSTS ?? '')
      .split(',')
      .map((host) =>
        host
          .trim()
          .toLowerCase()
          .replace(/^\[|\]$/g, ''),
      )
      .filter(Boolean),
  );
  if (
    [...allowedInternalHosts].some(
      (host) => host.includes('/') || host.includes('@'),
    )
  )
    throw new Error(
      'HOST_HTTP_ALLOWED_INTERNAL_HOSTS aceita somente hostnames exatos.',
    );
  if (
    env.HOST_HTTP_ALLOW_INSECURE === '1' &&
    env.NODE_ENV !== 'production' &&
    isLoopback(baseUrl.hostname)
  )
    allowedInternalHosts.add(
      baseUrl.hostname.toLowerCase().replace(/^\[|\]$/g, ''),
    );
  return { baseUrl, apiKey, maxResponseBytes, allowedInternalHosts };
}

export function createHttpHostIntegration(
  config: HostHttpConfig,
  fetchImpl: typeof fetch = fetch,
  resolveAddresses: (hostname: string) => Promise<string[]> = async (
    hostname,
  ) =>
    (await lookup(hostname, { all: true, verbatim: true })).map(
      ({ address }) => address,
    ),
): HostIntegration {
  const request = async (
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    let response: Response;
    try {
      const target = new URL(path, withTrailingSlash(config.baseUrl));
      await validateResolvedHost(
        target.hostname,
        config.allowedInternalHosts,
        resolveAddresses,
      );
      response = await fetchImpl(target, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
          'X-Omnia-Contract-Version': HOST_INTEGRATION_CONTRACT_VERSION,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (cause) {
      if (signal?.aborted) {
        throw new HostIntegrationError(
          'unknown',
          'Chamada ao Host cancelada.',
          { cause },
        );
      }
      throw new HostIntegrationError(
        'host_unavailable',
        'Não foi possível comunicar com o Host configurado.',
        { cause },
      );
    }

    if (!response.ok) {
      await cancelBody(response);
      throw new HostIntegrationError(
        statusCode(response.status),
        'O Host recusou ou não concluiu a operação solicitada.',
      );
    }
    return readBoundedJson(response, config.maxResponseBytes);
  };

  return {
    async loadConversationContext(
      input: HostContextRequest,
    ): Promise<HostConversationContext> {
      return (await request(
        CONTEXT_PATH,
        { principal: input.principal, conversation_id: input.conversation_id },
        input.signal,
      )) as HostConversationContext;
    },
    async executeTool(
      input: HostToolExecutionRequest,
    ): Promise<HostToolOutput> {
      return (await request(
        EXECUTE_PATH,
        { principal: input.principal, tool_call: input.tool_call },
        input.signal,
      )) as HostToolOutput;
    },
  };
}

async function validateResolvedHost(
  rawHostname: string,
  allowedInternalHosts: ReadonlySet<string>,
  resolveAddresses: (hostname: string) => Promise<string[]>,
): Promise<void> {
  const hostname = rawHostname.toLowerCase().replace(/^\[|\]$/g, '');
  const internalAllowed = allowedInternalHosts.has(hostname);
  const addresses =
    isIPv4(hostname) || isIPv6(hostname)
      ? [hostname]
      : await resolveAddresses(hostname);
  if (!addresses.length) throw new Error('Host HTTP sem endereços DNS.');
  if (addresses.some((address) => isNonPublicAddress(address))) {
    if (!internalAllowed || addresses.some(isMetadataAddress))
      throw new Error(
        'Host HTTP resolve para uma rede interna não autorizada.',
      );
  }
}

function isNonPublicAddress(address: string): boolean {
  if (isIPv4(address)) {
    const octets = address.split('.').map(Number);
    const [a, b] = octets;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a! >= 224 ||
      (a === 100 && b! >= 64 && b! <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b! >= 16 && b! <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0)
    );
  }
  if (!isIPv6(address)) return true;
  const ip = address.toLowerCase();
  return (
    ip === '::' ||
    ip === '::1' ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe8') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb') ||
    ip.startsWith('ff') ||
    ip.startsWith('2001:db8:') ||
    ip.startsWith('::ffff:')
  );
}

function isMetadataAddress(address: string): boolean {
  return (
    address === '169.254.169.254' || address.toLowerCase() === 'fd00:ec2::254'
  );
}

function withTrailingSlash(url: URL): URL {
  const copy = new URL(url);
  if (!copy.pathname.endsWith('/')) copy.pathname += '/';
  return copy;
}

function isLoopback(hostname: string): boolean {
  const normalized = hostname.toLocaleLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === 'localhost' ||
    normalized === '::1' ||
    (isIPv4(normalized) && normalized.startsWith('127.'))
  );
}

function statusCode(status: number): HostIntegrationError['code'] {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 400 || status === 422) return 'invalid_arguments';
  return 'host_unavailable';
}

async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function readBoundedJson(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await cancelBody(response);
    throw new HostIntegrationError(
      'unknown',
      'A resposta do Host excede o limite configurado.',
    );
  }
  if (!response.body) {
    throw new HostIntegrationError('unknown', 'O Host retornou corpo vazio.');
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new HostIntegrationError(
          'unknown',
          'A resposta do Host excede o limite configurado.',
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const raw = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString(
    'utf8',
  );
  try {
    return JSON.parse(raw) as unknown;
  } catch (cause) {
    throw new HostIntegrationError(
      'unknown',
      'O Host retornou JSON inválido.',
      { cause },
    );
  }
}
