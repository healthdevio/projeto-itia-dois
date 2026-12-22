import { protectEmbeddingInput } from '../protection/index.js';

export type EmbeddingInputType = 'passage' | 'query';

interface NvidiaEmbeddingResponse {
  data?: Array<{
    embedding?: number[];
    index?: number;
  }>;
  detail?: string;
  title?: string;
}

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-embed-1b';
const EXPECTED_DIMENSIONS = 2048;
const TIMEOUT_MS = 30_000;

export function embeddingProvider() {
  const provider = process.env.EMBEDDING_PROVIDER?.trim() || 'nvidia';
  if (provider !== 'nvidia' && provider !== 'ollama')
    throw new Error('EMBEDDING_PROVIDER deve ser nvidia ou ollama.');
  return provider;
}

export function embeddingModel() {
  if (embeddingProvider() === 'ollama') {
    const model = process.env.OLLAMA_EMBEDDING_MODEL?.trim();
    if (!model) throw new Error('Configure OLLAMA_EMBEDDING_MODEL.');
    return model;
  }
  return process.env.NVIDIA_EMBEDDING_MODEL?.trim() ?? DEFAULT_MODEL;
}

export async function generateEmbedding(
  text: string,
  inputType: EmbeddingInputType = 'passage',
): Promise<number[]> {
  if (!text.trim()) {
    throw new Error('O texto para gerar o embedding não pode estar vazio.');
  }

  // A protecao de dados é aplicada antes de qualquer chamada de rede.
  // O texto original nunca chega ao corpo da requisicao quando a politica
  // exigir mascaramento ou bloqueio. Qualquer falha na protecao interrompe
  // o fluxo antes do fetch (falha segura).
  const provider = embeddingProvider();
  const model = embeddingModel();
  const protectedText = protectEmbeddingInput(text, inputType, process.env);

  if (provider === 'ollama') {
    const base = process.env.OLLAMA_EMBEDDING_BASE_URL?.trim();
    if (!base) throw new Error('Configure OLLAMA_EMBEDDING_BASE_URL.');
    const response = await fetch(base.replace(/\/+$/, '') + '/api/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify({
        model,
        input: protectedText.text,
        dimensions: EXPECTED_DIMENSIONS,
        truncate: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok)
      throw new Error(
        'Falha na API de embeddings do Ollama (HTTP ' + response.status + ').',
      );
    const result = (await response.json()) as { embeddings?: number[][] };
    return validateVector(result.embeddings?.[0], 'Ollama');
  }

  const apiKey = process.env.NVIDIA_API_KEY;

  if (!apiKey) {
    throw new Error('A variável NVIDIA_API_KEY não está configurada.');
  }

  const baseUrl = (
    process.env.NVIDIA_EMBEDDING_BASE_URL || DEFAULT_BASE_URL
  ).replace(/\/+$/, '');

  const response = await fetch(`${baseUrl}/embeddings`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      model,
      input: protectedText.text,
      input_type: inputType,
      encoding_format: 'float',
      truncate: 'NONE',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(
      `Falha na API de embeddings da NVIDIA (HTTP ${response.status}).`,
    );
  }

  const result = (await response.json()) as NvidiaEmbeddingResponse;

  return validateVector(result.data?.[0]?.embedding, 'NVIDIA');
}

function validateVector(embedding: unknown, provider: string): number[] {
  if (
    !Array.isArray(embedding) ||
    embedding.length !== EXPECTED_DIMENSIONS ||
    !embedding.every(
      (value) => typeof value === 'number' && Number.isFinite(value),
    )
  ) {
    throw new Error(
      provider + ' retornou um vetor invalido. Esperados 2048 valores finitos.',
    );
  }

  return embedding;
}
