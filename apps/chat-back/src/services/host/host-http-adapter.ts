import { isIPv4 } from 'node:net';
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
  return { baseUrl, apiKey, maxResponseBytes };
}

export function createHttpHostIntegration(
  config: HostHttpConfig,
  fetchImpl: typeof fetch = fetch,
): HostIntegration {
  const request = async (
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    let response: Response;
    try {
      response = await fetchImpl(
        new URL(path, withTrailingSlash(config.baseUrl)),
        {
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
        },
      );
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
        'NÃ£o foi possÃ­vel comunicar com o Host configurado.',
        { cause },
      );
    }

    if (!response.ok) {
      await cancelBody(response);
      throw new HostIntegrationError(
        statusCode(response.status),
        'O Host recusou ou nÃ£o concluiu a operaÃ§Ã£o solicitada.',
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
      'O Host retornou JSON invÃ¡lido.',
      { cause },
    );
  }
}
