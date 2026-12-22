import { embeddingProvider } from '../embeddings/nvidia-embeddings.js';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { knowledgeBases, knowledgeBaseReleases } from '../src/db/schema.js';
import {
  createKnowledgeBase,
  createCandidateRelease,
  validateKnowledgeRelease,
} from '../ingestion/release-pipeline.js';
import { publishKnowledgeRelease } from '../rag/release-publisher.js';
import { resolveKnowledgeSnapshot } from '../rag/publication-resolver.js';
import { ingestCanonicalGuidance } from './ingest.js';
import { loadCanonicalGuidance } from './source.js';

const approvedHash =
  '233d1e857b0dc164b4ab2ed692297ef35a216a021f5fa2d92500d5655d0c4130';

export async function initializeGlobalGuidance() {
  const [existing] = await db
    .select({ id: knowledgeBases.id })
    .from(knowledgeBases)
    .where(eq(knowledgeBases.scope, 'global'))
    .limit(1);
  const releases = existing
    ? await db
        .select()
        .from(knowledgeBaseReleases)
        .where(eq(knowledgeBaseReleases.knowledgeBaseId, existing.id))
    : [];

  if (releases.some((r) => r.status === 'published')) {
    await resolveKnowledgeSnapshot();
    return 'Base Global ativa e validada. Nenhuma alteração.';
  }

  const source = await loadCanonicalGuidance(undefined, {
    expectedSha256: approvedHash,
  });
  const version = 'initial-' + source.sha256;
  const candidate = releases.find((r) => r.version === version);
  if (
    releases.length &&
    (!candidate ||
      releases.length !== 1 ||
      (candidate.status !== 'building' && candidate.status !== 'validated'))
  ) {
    throw new Error(
      'A Base Global tem outras versões. Revise antes de publicar.',
    );
  }
  if (
    embeddingProvider() === 'nvidia' &&
    !process.env.NVIDIA_API_KEY?.trim() &&
    candidate?.status !== 'validated'
  ) {
    throw new Error('Configure NVIDIA_API_KEY no core.');
  }
  const base =
    existing ??
    (await createKnowledgeBase({ name: 'Omnia Global', scope: 'global' }));
  const release = candidate ?? (await createCandidateRelease(base.id, version));
  if (release.status === 'building') {
    const result = await ingestCanonicalGuidance({
      knowledgeBaseId: base.id,
      releaseId: release.id,
      sourceVersion: source.sha256,
    });
    if (result.contentHash !== source.sha256)
      throw new Error('Hash divergente.');
    await validateKnowledgeRelease(release.id);
  }
  await publishKnowledgeRelease(base.id, release.id, { initialOnly: true });
  await resolveKnowledgeSnapshot();
  return 'Base Global publicada e validada.';
}
