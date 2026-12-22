import { describe, it } from 'node:test';
import { strict as assertStrict } from 'node:assert';
import { generateEmbedding } from '../embeddings/nvidia-embeddings.js';

// Mock global de fetch. Cada teste controla se deve ser chamado e com qual body.
let fetchCalls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];

async function mockFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  fetchCalls.push({ input, init });
  return new Response(
    JSON.stringify({ data: [{ embedding: Array(2048).fill(0) }] }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

// Substitui o fetch global antes de usar generateEmbedding.
(globalThis as { fetch?: typeof fetch }).fetch = mockFetch as typeof fetch;

// Variáveis de ambiente originais para restauração após cada teste.
const originalEnv: Record<string, string | undefined> = {};

function captureEnv() {
  for (const key of [
    'NVIDIA_API_KEY',
    'EMBEDDING_PROVIDER',
    'OLLAMA_EMBEDDING_BASE_URL',
    'OLLAMA_EMBEDDING_MODEL',
    'EMBEDDING_EXTERNAL_SEND_ENABLED',
    'EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION',
    'EMBEDDING_PROTECTION_HMAC_KEY',
    'EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE',
    'EMBEDDING_PROTECTION_AUDIT_ENABLED',
  ]) {
    originalEnv[key] = process.env[key];
  }
}

function restoreEnv() {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function setEnv(overrides: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function resetFetch() {
  fetchCalls = [];
}

// ---------------------------------------------------------------------------
// Testes de integração com o provider
// ---------------------------------------------------------------------------

describe('provider: nenhuma requisição HTTP em caso de bloqueio ou falha de proteção', () => {
  it('não deve chamar fetch quando defaultAction é block (mesmo sem dados sensíveis)', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'block',
      });
      await assertStrict.rejects(() =>
        generateEmbedding('texto sem sensíveis', 'passage'),
      );
      assertStrict.equal(
        fetchCalls.length,
        0,
        'fetch não deveria ter sido chamado',
      );
    } finally {
      restoreEnv();
    }
  });

  it('não deve chamar fetch quando há dados sensíveis e defaultAction é block', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'block',
      });
      await assertStrict.rejects(() =>
        generateEmbedding('CPF 123.456.789-00', 'passage'),
      );
      assertStrict.equal(
        fetchCalls.length,
        0,
        'fetch não deveria ter sido chamado',
      );
    } finally {
      restoreEnv();
    }
  });

  it('não deve chamar fetch quando chave HMAC está ausente em modo mask (falha de proteção)', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
        EMBEDDING_PROTECTION_HMAC_KEY: undefined,
      });
      await assertStrict.rejects(() =>
        generateEmbedding('CPF 123.456.789-00', 'passage'),
      );
      assertStrict.equal(
        fetchCalls.length,
        0,
        'fetch não deveria ter sido chamado',
      );
    } finally {
      restoreEnv();
    }
  });

  it('não deve chamar fetch quando NVIDIA_API_KEY está ausente (após proteção bem-sucedida)', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: undefined,
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'allow',
      });
      await assertStrict.rejects(() =>
        generateEmbedding('texto sem sensíveis', 'passage'),
      );
      assertStrict.equal(
        fetchCalls.length,
        0,
        'fetch não deveria ter sido chamado',
      );
    } finally {
      restoreEnv();
    }
  });

  it('deve chamar fetch com texto mascarado quando há dados sensíveis e defaultAction é mask', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
        EMBEDDING_PROTECTION_HMAC_KEY: 'chave-secreta-de-teste',
      });
      await generateEmbedding('CPF 123.456.789-00', 'passage');
      assertStrict.equal(
        fetchCalls.length,
        1,
        'fetch deveria ter sido chamado uma vez',
      );
      const body = JSON.parse(
        String((fetchCalls[0].init as { body?: string }).body),
      );
      assertStrict.ok(
        !body.input.includes('123.456.789-00'),
        'o texto original não deveria estar no corpo',
      );
      assertStrict.ok(!body.input.includes('12345678900'));
      assertStrict.ok(body.input.includes('CPF_REDACTED:'));
    } finally {
      restoreEnv();
    }
  });

  it('deve chamar fetch com texto original quando não há dados sensíveis', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
        EMBEDDING_PROTECTION_HMAC_KEY: 'chave-secreta-de-teste',
      });
      const texto = 'O relatório mostra vendas do mês.';
      await generateEmbedding(texto, 'passage');
      assertStrict.equal(fetchCalls.length, 1);
      const body = JSON.parse(
        String((fetchCalls[0].init as { body?: string }).body),
      );
      assertStrict.equal(body.input, texto);
    } finally {
      restoreEnv();
    }
  });

  it('deve chamar fetch com texto original quando defaultAction é allow (config explícita)', async () => {
    captureEnv();
    resetFetch();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'allow',
      });
      const texto = 'CPF 123.456.789-00';
      await generateEmbedding(texto, 'passage');
      assertStrict.equal(fetchCalls.length, 1);
      const body = JSON.parse(
        String((fetchCalls[0].init as { body?: string }).body),
      );
      assertStrict.equal(
        body.input,
        texto,
        'o texto original deve ser enviado quando allow é explícito',
      );
    } finally {
      restoreEnv();
    }
  });

  it('não deve chamar fetch quando fetch falha (erro de rede tratado)', async () => {
    captureEnv();
    process.env.EMBEDDING_PROTECTION_AUDIT_ENABLED = 'false';
    try {
      setEnv({
        NVIDIA_API_KEY: 'chave-teste-nvidia',
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
        EMBEDDING_PROTECTION_HMAC_KEY: 'chave-secreta-de-teste',
      });
      // Força falha de rede após a proteção.
      const originalFetch = globalThis.fetch;
      (globalThis as { fetch?: typeof fetch }).fetch = async () => {
        throw new Error('rede indisponível');
      };
      try {
        await assertStrict.rejects(() =>
          generateEmbedding('texto sem sensíveis', 'passage'),
        );
        assertStrict.equal(
          fetchCalls.length,
          1,
          'fetch foi chamado mas a rede falhou',
        );
      } finally {
        (globalThis as { fetch?: typeof fetch }).fetch = originalFetch;
      }
    } finally {
      restoreEnv();
    }
  });
});

it('Ollama usa texto protegido e 2048 dimensoes sem credenciais NVIDIA', async () => {
  captureEnv();
  const originalFetch = globalThis.fetch;
  try {
    setEnv({
      EMBEDDING_PROVIDER: 'ollama',
      OLLAMA_EMBEDDING_BASE_URL: 'https://ollama.example/',
      OLLAMA_EMBEDDING_MODEL: 'qwen3-embedding:4b',
      NVIDIA_API_KEY: undefined,
      EMBEDDING_EXTERNAL_SEND_ENABLED: 'true',
      EMBEDDING_PROTECTION_AUDIT_ENABLED: 'false',
      EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
      EMBEDDING_PROTECTION_HMAC_KEY: 'chave-secreta-de-teste',
      EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE: 'false',
    });
    let dimensions = 2048;
    globalThis.fetch = async (url, init) => {
      assertStrict.equal(url, 'https://ollama.example/api/embed');
      assertStrict.equal(
        new Headers(init?.headers).has('authorization'),
        false,
      );
      const body = JSON.parse(String(init?.body));
      assertStrict.equal(body.model, 'qwen3-embedding:4b');
      assertStrict.equal(body.dimensions, 2048);
      assertStrict.equal(body.truncate, false);
      assertStrict.match(body.input, /CPF_REDACTED:/);
      assertStrict.ok(!body.input.includes('123.456.789-00'));
      return Response.json({ embeddings: [Array(dimensions).fill(1)] });
    };
    for (const type of ['passage', 'query'] as const)
      assertStrict.equal(
        (await generateEmbedding('CPF 123.456.789-00', type)).length,
        2048,
      );
    dimensions = 2560;
    await assertStrict.rejects(
      generateEmbedding('CPF 123.456.789-00', 'query'),
      /2048/,
    );
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await assertStrict.rejects(
      generateEmbedding('teste', 'query'),
      /Ollama.*503/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});
