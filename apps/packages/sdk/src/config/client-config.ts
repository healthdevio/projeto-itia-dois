export interface ChatOmniaClientConfig {
  /** URL absoluta da API, incluindo eventual prefixo de implantação. */
  baseUrl: string;
  /** Headers definidos pelo consumidor para o mecanismo de identidade do ambiente. */
  headers?: HeadersInit;
  /** Transporte fetch substituível para ambientes e testes. */
  fetch?: typeof fetch;
}

export interface ResolvedClientConfig {
  baseUrl: string;
  headers?: HeadersInit;
  fetch: typeof fetch;
}

export function resolveClientConfig(
  config: ChatOmniaClientConfig,
): ResolvedClientConfig {
  if (!config || typeof config.baseUrl !== 'string' || !config.baseUrl.trim()) {
    throw new TypeError('A configuração baseUrl é obrigatória.');
  }

  let url: URL;
  try {
    url = new URL(config.baseUrl);
  } catch {
    throw new TypeError(
      'A configuração baseUrl deve ser uma URL absoluta HTTP(S).',
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError('A configuração baseUrl deve usar HTTP ou HTTPS.');
  }
  if (url.username || url.password) {
    throw new TypeError('A configuração baseUrl não pode conter credenciais.');
  }

  const fetchImpl = config.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('Este ambiente não disponibiliza fetch.');
  }

  return {
    baseUrl: url.toString().replace(/\/+$/, ''),
    headers: config.headers,
    fetch: fetchImpl,
  };
}
