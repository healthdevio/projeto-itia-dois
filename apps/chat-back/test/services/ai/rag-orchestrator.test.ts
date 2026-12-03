import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RagOrchestrator } from '../../../../packages/omnia-ai/orchestration/rag-orchestrator.js';

void describe('RagOrchestrator', () => {
  void it('não tenta recuperar conhecimento sem base autorizada', async () => {
    const response = await new RagOrchestrator().retrieve({
      query: 'consulta de teste',
      userId: 'user-1',
    });

    assert.equal(response.context, '');
    assert.deepEqual(response.sources, []);
    assert.equal(response.stats.candidates, 0);
    assert.equal(response.stats.included, 0);
  });
});
