import { createHash } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import type {
  ResolvedKnowledgePublication,
  ResolvedMandatoryGuidance,
} from '../../sdk/contracts/knowledge-request.js';
import {
  knowledgeBaseReleases,
  knowledgeBases,
  knowledgeDocuments,
} from '../src/db/schema.js';
import { parseCanonicalGuidance } from '../canonical/source.js';

export function shouldIncludePrivatePublication(
  policy: 'required' | 'optional' | 'disabled',
  authorizedHostId: string | undefined,
  activePublicationCount: number,
): boolean {
  if (policy === 'disabled') return false;
  if (!authorizedHostId?.trim())
    throw new Error('A política privada exige identidade Host autorizada.');
  if (
    activePublicationCount > 1 ||
    (policy === 'required' && activePublicationCount !== 1)
  )
    throw new Error(
      `Estado de publicação privada inválido para ${authorizedHostId}.`,
    );
  return activePublicationCount === 1;
}

/** Resolve only active publications; caller must supply a trusted host authorization. */
export async function resolveKnowledgeSnapshot(
  options: {
    authorizedHostId?: string;
    privatePolicy?: 'required' | 'optional' | 'disabled';
  } = {},
): Promise<{
  publications: ResolvedKnowledgePublication[];
  mandatoryGuidance: ResolvedMandatoryGuidance;
}> {
  if (
    options.authorizedHostId !== undefined &&
    !options.authorizedHostId.trim()
  ) {
    throw new Error('O identificador do hospedeiro autorizado está vazio.');
  }

  const privatePolicy =
    options.privatePolicy ??
    (options.authorizedHostId ? 'required' : 'disabled');
  if (privatePolicy !== 'disabled' && !options.authorizedHostId)
    throw new Error('A política privada exige identidade Host autorizada.');
  const hostCondition =
    options.authorizedHostId && privatePolicy !== 'disabled'
      ? and(
          eq(knowledgeBases.scope, 'host'),
          eq(knowledgeBases.hostId, options.authorizedHostId),
        )
      : undefined;
  const { db } = await import('../src/db/index.js');
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`,
    );
    const rows = await tx
      .select({
        knowledgeBaseId: knowledgeBases.id,
        releaseId: knowledgeBaseReleases.id,
        scope: knowledgeBases.scope,
        hostId: knowledgeBases.hostId,
      })
      .from(knowledgeBaseReleases)
      .innerJoin(
        knowledgeBases,
        eq(knowledgeBaseReleases.knowledgeBaseId, knowledgeBases.id),
      )
      .where(
        and(
          eq(knowledgeBaseReleases.status, 'published'),
          hostCondition
            ? or(eq(knowledgeBases.scope, 'global'), hostCondition)
            : eq(knowledgeBases.scope, 'global'),
        ),
      );

    const global = rows.filter(
      (row) => row.scope === 'global' && row.hostId === null,
    );
    if (global.length !== 1) {
      throw new Error(
        `Esperada uma publicação Global ativa; encontradas ${global.length}.`,
      );
    }

    const result: ResolvedKnowledgePublication[] = [
      {
        knowledgeBaseId: global[0]!.knowledgeBaseId,
        releaseId: global[0]!.releaseId,
        scope: 'global',
        hostId: null,
      },
    ];

    if (options.authorizedHostId && privatePolicy !== 'disabled') {
      const host = rows.filter(
        (row) =>
          row.scope === 'host' && row.hostId === options.authorizedHostId,
      );
      if (
        shouldIncludePrivatePublication(
          privatePolicy,
          options.authorizedHostId,
          host.length,
        ) &&
        host[0]
      )
        result.push({
          knowledgeBaseId: host[0]!.knowledgeBaseId,
          releaseId: host[0]!.releaseId,
          scope: 'host',
          hostId: options.authorizedHostId,
        });
    }
    const [guidance] = await tx
      .select({
        releaseId: knowledgeBaseReleases.id,
        sourceKey: knowledgeDocuments.sourceKey,
        sourceVersion: knowledgeDocuments.sourceVersion,
        contentHash: knowledgeDocuments.contentHash,
        content: knowledgeDocuments.content,
      })
      .from(knowledgeDocuments)
      .innerJoin(
        knowledgeBaseReleases,
        eq(knowledgeDocuments.releaseId, knowledgeBaseReleases.id),
      )
      .where(
        and(
          eq(knowledgeDocuments.knowledgeBaseId, global[0]!.knowledgeBaseId),
          eq(knowledgeDocuments.releaseId, global[0]!.releaseId),
          eq(knowledgeBaseReleases.status, 'published'),
          eq(knowledgeDocuments.sourceKey, 'omnia/global/core-guidance'),
          eq(knowledgeDocuments.role, 'mandatory_global_guidance'),
        ),
      )
      .limit(1);
    if (
      !guidance ||
      !guidance.sourceVersion ||
      !guidance.contentHash ||
      guidance.sourceKey !== 'omnia/global/core-guidance'
    ) {
      throw new Error(
        'A publicação Global ativa não contém o documento obrigatório identificado.',
      );
    }
    const actualHash = createHash('sha256')
      .update(Buffer.from(guidance.content, 'utf8'))
      .digest('hex');
    if (actualHash !== guidance.contentHash)
      throw new Error(
        'O conteúdo integral não corresponde ao hash da publicação ativa.',
      );
    parseCanonicalGuidance(Buffer.from(guidance.content, 'utf8'), {
      expectedSha256: guidance.contentHash,
    });
    return {
      publications: result,
      mandatoryGuidance: {
        releaseId: guidance.releaseId,
        sourceKey: 'omnia/global/core-guidance',
        sourceVersion: guidance.sourceVersion,
        contentHash: guidance.contentHash,
        content: guidance.content,
      },
    };
  });
}

export async function resolveKnowledgePublications(
  options: {
    authorizedHostId?: string;
    privatePolicy?: 'required' | 'optional' | 'disabled';
  } = {},
): Promise<ResolvedKnowledgePublication[]> {
  return (await resolveKnowledgeSnapshot(options)).publications;
}
