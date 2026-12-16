import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RagOrchestrator } from '../../../../packages/omnia-ai/orchestration/rag-orchestrator.js';

void describe('RagOrchestrator', () => {
  void it('recusa explicitamente recuperar sem publicação autorizada', async () => {
    await assert.rejects(
      () =>
        new RagOrchestrator().retrieve({
          query: 'consulta de teste',
          userId: 'user-1',
          publications: [],
          mandatoryGuidance: {
            releaseId: 'x',
            sourceKey: 'omnia/global/core-guidance',
            sourceVersion: 'x',
            contentHash: 'x',
            content: 'x',
          },
        }),
      /publicações autorizadas resolvidas pelo backend/,
    );
  });
});
