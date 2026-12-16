import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { closeDb, db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeBaseReleases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';
import { EMBEDDING_DIMENSIONS } from '../vector-store/similarity-search.js';
import { assertDisposableKnowledgeDatabase } from '../test-utils/isolation.js';
import {
  assembleRagContext,
  retrieveRagContext,
  retrieveRagContextByEmbedding,
  resolveKnowledgePublications,
} from './index.js';

const POSITION = {
  cadastro: 0,
  relatorios: 1,
  faturamento: 2,
} as const;

function unitVector(position: number): number[] {
  return Array.from({ length: EMBEDDING_DIMENSIONS }, (_, index) =>
    index === position ? 1 : 0,
  );
}

function combine(
  ...entries: Array<[position: number, weight: number]>
): number[] {
  const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);

  for (const [position, weight] of entries) {
    vector[position] = weight;
  }

  return vector;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function closeTo(actual: number, expected: number, tolerance = 0.01): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

async function main() {
  await assertDisposableKnowledgeDatabase();
  let createdBaseIds: string[] = [];

  const cleanup = async () => {
    if (createdBaseIds.length === 0) {
      return;
    }
    console.log('Fixtures mantidos até o descarte do PostgreSQL descartável.');
    createdBaseIds = [];
  };

  try {
    const versionResult = await db.execute(
      sql`SELECT extversion FROM pg_extension WHERE extname = 'vector'`,
    );

    if (!versionResult.rows[0]?.extversion) {
      throw new Error(
        'A extensão pgvector não está instalada. Rode as migrations do pacote.',
      );
    }

    const [baseA] = await db
      .insert(knowledgeBases)
      .values({
        name: 'Teste RAG — base A',
        description: 'Base temporária criada pelo teste do fluxo RAG.',
        scope: 'global',
      })
      .returning();

    if (!baseA) {
      throw new Error('Não foi possível criar a base de teste.');
    }

    createdBaseIds = [baseA.id];

    const [release] = await db
      .insert(knowledgeBaseReleases)
      .values({
        knowledgeBaseId: baseA.id,
        version: `test-${Date.now()}`,
      })
      .returning();
    if (!release) throw new Error('Não foi possível criar a release de teste.');

    const [documentA] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: baseA.id,
        releaseId: release.id,
        sourceKey: 'test/cadastro',
        role: 'complementary',
        sourceVersion: '1',
        contentHash: 'a'.repeat(64),
        title: 'Cadastro de clientes',
        source: 'cadastro.txt',
        content: 'Documento temporário sobre cadastro e relatórios.',
      })
      .returning();

    const [documentB] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: baseA.id,
        releaseId: release.id,
        sourceKey: 'test/faturamento',
        role: 'complementary',
        sourceVersion: '1',
        contentHash: 'b'.repeat(64),
        title: 'Faturamento',
        source: 'faturamento.txt',
        content: 'Documento temporário sobre faturamento.',
      })
      .returning();

    const [mandatoryDocument] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: baseA.id,
        releaseId: release.id,
        sourceKey: 'omnia/global/core-guidance',
        role: 'mandatory_global_guidance',
        sourceVersion: '1',
        contentHash: 'c'.repeat(64),
        title: 'Orientação integral obrigatória',
        content: 'Fixture local da orientação obrigatória.',
      })
      .returning();

    if (!documentA || !documentB || !mandatoryDocument) {
      throw new Error('Não foi possível criar os documentos de teste.');
    }

    const [chunkCadastro] = await db
      .insert(knowledgeChunks)
      .values({
        documentId: documentA.id,
        content:
          'Para cadastrar um novo cliente, acesse o menu Clientes e clique em Novo cliente. Preencha nome, e-mail e documento.',
        chunkIndex: 0,
        embedding: unitVector(POSITION.cadastro),
      })
      .returning();

    const [chunkRelatorios] = await db
      .insert(knowledgeChunks)
      .values({
        documentId: documentA.id,
        content:
          'O relatório de vendas mostra o total por período, por vendedor e por produto.',
        chunkIndex: 1,
        embedding: unitVector(POSITION.relatorios),
      })
      .returning();

    const [chunkFaturamento] = await db
      .insert(knowledgeChunks)
      .values({
        documentId: documentB.id,
        content:
          'A fatura é gerada após a confirmação do pedido e vence em 30 dias.',
        chunkIndex: 0,
        embedding: unitVector(POSITION.faturamento),
      })
      .returning();

    await db.insert(knowledgeChunks).values({
      documentId: mandatoryDocument.id,
      content: 'Este chunk obrigatório não deve reaparecer no RAG.',
      chunkIndex: 0,
      embedding: unitVector(POSITION.cadastro),
    });

    if (!chunkCadastro || !chunkRelatorios || !chunkFaturamento) {
      throw new Error('Não foi possível criar os chunks de teste.');
    }

    await db
      .update(knowledgeBaseReleases)
      .set({
        manifestHash: 'c'.repeat(64),
        status: 'validated',
      })
      .where(sql`${knowledgeBaseReleases.id} = ${release.id}`);
    await db
      .update(knowledgeBaseReleases)
      .set({ status: 'published' })
      .where(sql`${knowledgeBaseReleases.id} = ${release.id}`);
    const publications = [
      {
        knowledgeBaseId: baseA.id,
        releaseId: release.id,
        scope: 'global' as const,
        hostId: null,
      },
    ];

    const queryEmbedding = combine(
      [POSITION.cadastro, 0.8],
      [POSITION.relatorios, 0.6],
    );

    console.log('Montando o contexto RAG...');

    const result = await retrieveRagContextByEmbedding({
      embedding: queryEmbedding,
      query: 'Como cadastro um novo cliente?',
      publications,
      limit: 3,
    });

    console.log(result.context);

    assert(result.sources.length === 3, 'O RAG deveria usar três chunks.');
    assert(
      result.sources[0]?.chunkId === chunkCadastro.id,
      'O primeiro chunk deveria ser o de cadastro.',
    );
    assert(
      result.sources[1]?.chunkId === chunkRelatorios.id,
      'O segundo chunk deveria ser o de relatórios.',
    );
    assert(
      result.sources[2]?.chunkId === chunkFaturamento.id,
      'O terceiro chunk deveria ser o de faturamento.',
    );
    assert(
      closeTo(result.sources[0].similarity, 0.8),
      'A similaridade do cadastro deveria ser próxima de 0,8.',
    );
    assert(
      closeTo(result.sources[1].similarity, 0.6),
      'A similaridade dos relatórios deveria ser próxima de 0,6.',
    );
    assert(
      result.sources[0].content.includes('Para cadastrar um novo cliente'),
      'A fonte deveria expor o conteúdo usado no contexto.',
    );
    assert(
      result.sources.map((source) => source.rank).join(',') === '1,2,3',
      'As fontes deveriam estar numeradas na ordem de similaridade.',
    );
    assert(
      result.context.startsWith('Trechos de conhecimento recuperados'),
      'O contexto deveria começar pelo cabeçalho.',
    );
    assert(
      result.context.includes('Cadastro de clientes') &&
        result.context.includes('cadastro.txt') &&
        result.context.includes('Faturamento'),
      'O contexto deveria citar os documentos e suas origens.',
    );
    assert(
      result.stats.candidates === 3 &&
        result.stats.included === 3 &&
        result.stats.skipped === 0 &&
        result.stats.truncated === false,
      'As estatísticas do contexto padrão estão incorretas.',
    );
    assert(
      result.stats.contextChars === result.context.length,
      'contextChars deveria corresponder ao contexto montado.',
    );

    console.log('Verificando contexto vazio...');

    const empty = assembleRagContext([]);

    assert(empty.context === '', 'Sem chunks, o contexto deveria ser vazio.');
    assert(empty.sources.length === 0, 'Sem chunks, não deveria haver fontes.');
    assert(
      empty.stats.candidates === 0 && empty.stats.included === 0,
      'Sem chunks, as estatísticas deveriam ser zero.',
    );

    console.log('Limitando chunks por documento...');

    const diversified = await retrieveRagContextByEmbedding({
      embedding: queryEmbedding,
      publications,
      limit: 3,
      maxChunksPerDocument: 1,
    });

    assert(
      diversified.sources.length === 2,
      'Com um chunk por documento, deveriam sobrar dois chunks.',
    );
    assert(
      new Set(diversified.sources.map((source) => source.documentId)).size ===
        2,
      'Cada fonte deveria vir de um documento diferente.',
    );
    assert(
      diversified.stats.skipped === 1,
      'Um chunk deveria ter sido descartado pelo limite por documento.',
    );

    console.log('Respeitando o orçamento de caracteres...');

    const budgeted = await retrieveRagContextByEmbedding({
      embedding: queryEmbedding,
      publications,
      limit: 3,
      maxContextChars: 250,
    });

    assert(
      budgeted.context.length <= 250,
      'O contexto não deveria ultrapassar o orçamento de 250 caracteres.',
    );
    assert(
      budgeted.stats.maxContextChars === 250,
      'O orçamento deveria ser registrado nas estatísticas.',
    );
    assert(
      budgeted.stats.truncated || budgeted.stats.skipped > 0,
      'O orçamento pequeno deveria cortar ou descartar conteúdo.',
    );

    console.log('Verificando ausência de resultados...');

    const noResults = await retrieveRagContextByEmbedding({
      embedding: queryEmbedding,
      publications,
      limit: 3,
      minSimilarity: 0.99,
    });

    assert(
      noResults.sources.length === 0 && noResults.context === '',
      'Sem chunks acima da similaridade mínima, o contexto deveria ser vazio.',
    );

    console.log('Validando opções inválidas...');

    let rejected = false;
    try {
      assembleRagContext([], { maxContextChars: 10 });
    } catch {
      rejected = true;
    }
    assert(
      rejected,
      'Um orçamento de contexto inválido deveria ser rejeitado.',
    );

    rejected = false;
    try {
      assembleRagContext([], { maxChunksPerDocument: 0 });
    } catch {
      rejected = true;
    }
    assert(
      rejected,
      'Um limite de chunks por documento inválido deveria ser rejeitado.',
    );

    console.log('Teste determinístico do RAG concluído com sucesso.');

    await cleanup();

    const textQuery = process.env.TEST_QUERY;

    if (textQuery) {
      console.log(`\nExecutando o RAG real para: "${textQuery}"`);

      const textResult = await retrieveRagContext(textQuery, {
        publications: await resolveKnowledgePublications(),
        limit: Number(process.env.TEST_LIMIT ?? 5),
      });

      console.log(textResult.context);
      console.log(
        `\n${textResult.stats.included}/${textResult.stats.candidates} chunks · ` +
          `${textResult.stats.contextChars} chars · ${textResult.durationMs}ms`,
      );
    } else {
      console.log(
        '\nDefina TEST_QUERY para executar o RAG com texto real (usa a NVIDIA).',
      );
    }
  } catch (error) {
    console.error(
      'Erro no teste do RAG:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  } finally {
    try {
      await cleanup();
    } finally {
      await closeDb();
    }
  }
}

main();
