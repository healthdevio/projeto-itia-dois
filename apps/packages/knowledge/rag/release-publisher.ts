import { and, eq, sql } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { knowledgeBaseReleases, knowledgeBases } from '../src/db/schema.js';
import { verifyKnowledgeReleaseWith } from './release-integrity.js';

/** Publish a validated release or roll back to a superseded one atomically per base. */
export async function publishKnowledgeRelease(
  knowledgeBaseId: string,
  releaseId: string,
  options: { initialOnly?: boolean } = {},
): Promise<void> {
  await db.transaction(async (tx) => {
    const [base] = await tx
      .select({ id: knowledgeBases.id, scope: knowledgeBases.scope })
      .from(knowledgeBases)
      .where(eq(knowledgeBases.id, knowledgeBaseId))
      .for('update');
    if (!base || !base.scope)
      throw new Error('Base inexistente ou não classificada.');

    const [target] = await tx
      .select({
        id: knowledgeBaseReleases.id,
        status: knowledgeBaseReleases.status,
      })
      .from(knowledgeBaseReleases)
      .where(
        and(
          eq(knowledgeBaseReleases.id, releaseId),
          eq(knowledgeBaseReleases.knowledgeBaseId, knowledgeBaseId),
        ),
      )
      .for('update');
    if (
      !target ||
      (target.status !== 'validated' &&
        target.status !== 'superseded' &&
        target.status !== 'published')
    ) {
      throw new Error(
        'Somente releases validadas ou superseded podem ser publicadas.',
      );
    }

    if (target.status === 'published') return;

    await verifyKnowledgeReleaseWith(tx, releaseId, knowledgeBaseId);

    // Under the base lock, refuse to replace a concurrent publication.
    if (options.initialOnly) {
      const [active] = await tx
        .select({ id: knowledgeBaseReleases.id })
        .from(knowledgeBaseReleases)
        .where(
          and(
            eq(knowledgeBaseReleases.knowledgeBaseId, knowledgeBaseId),
            eq(knowledgeBaseReleases.status, 'published'),
          ),
        )
        .limit(1);
      if (active) throw new Error('Já existe uma publicação ativa.');
    } else {
      await tx
        .update(knowledgeBaseReleases)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(knowledgeBaseReleases.knowledgeBaseId, knowledgeBaseId),
            eq(knowledgeBaseReleases.status, 'published'),
          ),
        );
    }
    await tx
      .update(knowledgeBaseReleases)
      .set({ status: 'published' })
      .where(eq(knowledgeBaseReleases.id, releaseId));

    // Confirma que o estado final possui exatamente uma versão ativa.
    const published = await tx.execute(sql`
      SELECT count(*)::int AS count
      FROM knowledge_base_releases
      WHERE knowledge_base_id = ${knowledgeBaseId} AND status = 'published'
    `);
    if (Number(published.rows[0]?.count) !== 1) {
      throw new Error(
        'A publicação não terminou com exatamente uma release ativa.',
      );
    }
  });
}
