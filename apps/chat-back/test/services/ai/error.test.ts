import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AIError,
  isAbortError,
  isRetryableHttpStatus,
} from '../../../src/services/ai/error.js';

describe('AIError e classificação de falhas', () => {
  it('marca HTTP 402, 429 e 5xx como retryable por padrão', () => {
    assert.equal(new AIError('sem saldo', 402).retryable, true);
    assert.equal(new AIError('rate limit', 429).retryable, true);
    assert.equal(new AIError('bad gateway', 502).retryable, true);
    assert.equal(new AIError('service unavailable', 503).retryable, true);
    assert.equal(isRetryableHttpStatus(500), true);
  });

  it('não marca HTTP 400, 401 e 403 como retryable por padrão', () => {
    assert.equal(new AIError('bad request', 400).retryable, false);
    assert.equal(new AIError('unauthorized', 401).retryable, false);
    assert.equal(new AIError('forbidden', 403).retryable, false);
  });

  it('não marca erro sem status HTTP como retryable por padrão', () => {
    const configError = new AIError('NVIDIA_API_KEY ausente');
    assert.equal(configError.status, undefined);
    assert.equal(configError.retryable, false);
  });

  it('permite forçar retryable explicitamente e preserva cause e code', () => {
    const rootCause = new Error('ECONNRESET');
    const err = new AIError('falha transitória de rede', undefined, {
      retryable: true,
      code: 'network',
      cause: rootCause,
    });

    assert.equal(err.retryable, true);
    assert.equal(err.code, 'network');
    assert.equal(err.cause, rootCause);
  });

  it('nunca marca cancelamento como retryable e reconhece isAbortError', () => {
    const abortErr = new AIError('cancelado pelo cliente', undefined, {
      retryable: true,
      code: 'abort',
    });
    assert.equal(abortErr.retryable, false);
    assert.equal(isAbortError(abortErr), true);

    const domAbort = new Error('aborted');
    domAbort.name = 'AbortError';
    assert.equal(isAbortError(domAbort), true);
    assert.equal(isAbortError(new AIError('outro', 502)), false);
  });
});
