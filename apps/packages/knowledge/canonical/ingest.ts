import { loadCanonicalGuidance } from './source.js';
import {
  ingestKnowledgeDocument,
  type IngestKnowledgeDocumentInput,
} from '../ingestion/ingest-document.js';

export async function ingestCanonicalGuidance(input: {
  knowledgeBaseId: string;
  releaseId: string;
  sourceVersion: string;
  generate?: IngestKnowledgeDocumentInput['generate'];
  maxChunkChars?: number;
}) {
  const guidance = await loadCanonicalGuidance();
  return ingestKnowledgeDocument({
    knowledgeBaseId: input.knowledgeBaseId,
    releaseId: input.releaseId,
    sourceKey: 'omnia/global/core-guidance',
    role: 'mandatory_global_guidance',
    sourceVersion: input.sourceVersion,
    title: 'Base de Conhecimento e Diretrizes de Comportamento da IA do Omnia',
    source: 'BASE-CONHECIMENTO-OMNIA-ATUALIZADA.md',
    sourceBytes: guidance.bytes,
    metadata: {
      canonical_source: true,
      sha256: guidance.sha256,
      sections: guidance.sectionNumbers.length,
      pillars: guidance.pillarNumbers.length,
      golden_rules: guidance.goldenRuleNumbers.length,
    },
    generate: input.generate,
    maxChunkChars: input.maxChunkChars,
  });
}
