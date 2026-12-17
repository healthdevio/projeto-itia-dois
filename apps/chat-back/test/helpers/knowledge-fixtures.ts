import { createHash } from 'node:crypto';

const content = 'Documento obrigatório integral de teste.';
export const TEST_MANDATORY_GUIDANCE = {
  releaseId: '00000000-0000-0000-0000-000000000001',
  sourceKey: 'omnia/global/core-guidance' as const,
  sourceVersion: 'test',
  contentHash: createHash('sha256')
    .update(Buffer.from(content, 'utf8'))
    .digest('hex'),
  content,
};
