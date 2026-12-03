import 'dotenv/config';
import { inArray, sql } from 'drizzle-orm';
import { closeDb, db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';
import {
  EMBEDDING_DIMENSIONS,
  searchSimilarChunksByEmbedding,
  searchSimilarChunksByText,
} from './similarity-search.js';

// Teste determinístico; com TEST_QUERY também faz uma busca real via NVIDIA.
const VECTOR_POSITION = {
  chunkA: 0,
  chunkB: 1,
  chunkC: 2,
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

function describeResults(
  results: Awaited<ReturnType<typeof searchSimilarChunksByEmbedding>>,
): string {
  return results
    .map(
      (result) =>
        `  - ${result.content} (similaridade ${result.similarity.toFixed(4)})`,
    )
    .join('\n');
}

async function main() {
  let createdBaseIds: string[] = [];

  const cleanup = async () => {
    if (createdBaseIds.length > 0) {
      await db
        .delete(knowledgeBases)
        .where(inArray(knowledgeBases.id, createdBaseIds));

      console.log('Dados sintéticos removidos.');
      createdBaseIds = [];
    }
  };

  try {
    console.log('Verificando pgvector...');

    const versionResult = await db.execute(
      sql`SELECT extversion FROM pg_extension WHERE extname = 'vector'`,
    );
    const pgvectorVersion = versionResult.rows[0]?.extversion;

    if (!pgvectorVersion) {
      throw new Error(
        'A extensão pgvector não está instalada. Rode as migrations do pacote.',
      );
    }

    console.log(`pgvector instalado: ${pgvectorVersion}`);

    const indexResult = await db.execute(
      sql`SELECT indexname FROM pg_indexes
          WHERE tablename = 'knowledge_chunks'
            AND indexname = 'knowledge_chunks_embedding_halfvec_hnsw_idx'`,
    );

    if (indexResult.rows.length === 0) {
      console.warn(
        'Aviso: índice HNSW não encontrado. A busca funciona, mas sem índice.',
      );
    } else {
      console.log('Índice HNSW encontrado.');
    }

    console.log('Criando dados sintéticos...');

    const [baseA] = await db
      .insert(knowledgeBases)
      .values({
        name: 'Teste de similaridade — base A',
        description: 'Base temporária criada pelo teste de integração.',
      })
      .returning();

    const [baseB] = await db
      .insert(knowledgeBases)
      .values({
        name: 'Teste de similaridade — base B',
        description: 'Base temporária criada pelo teste de integração.',
      })
      .returning();

    if (!baseA || !baseB) {
      throw new Error('Não foi possível criar as bases de teste.');
    }

    createdBaseIds = [baseA.id, baseB.id];

    const [documentA] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: baseA.id,
        title: 'Documento A',
        content: 'Documento temporário sobre cadastro e relatórios.',
      })
      .returning();

    const [documentB] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: baseB.id,
        title: 'Documento B',
        content: 'Documento temporário sobre faturamento.',
      })
      .returning();

    if (!documentA || !documentB) {
      throw new Error('Não foi possível criar os documentos de teste.');
    }

    const [chunkA] = await db
      .insert(knowledgeChunks)
      .values({
        documentId: documentA.id,
        content: 'Cadastro de clientes',
        chunkIndex: 0,
        embedding: unitVector(VECTOR_POSITION.chunkA),
      })
      .returning();

    const [chunkB] = await db
      .insert(knowledgeChunks)
      .values({
        documentId: documentA.id,
        content: 'Relatórios comerciais',
        chunkIndex: 1,
        embedding: unitVector(VECTOR_POSITION.chunkB),
      })
      .returning();

    const [chunkC] = await db
      .insert(knowledgeChunks)
      .values({
        documentId: documentB.id,
        content: 'Faturamento',
        chunkIndex: 0,
        embedding: unitVector(VECTOR_POSITION.chunkC),
      })
      .returning();

    if (!chunkA || !chunkB || !chunkC) {
      throw new Error('Não foi possível criar os chunks de teste.');
    }

    // A consulta fica mais próxima do chunk A (0,8) e depois do chunk B (0,6).
    const queryEmbedding = combine([0, 0.8], [1, 0.6]);

    console.log('Buscando os três chunks mais próximos...');

    const allResults = await searchSimilarChunksByEmbedding({
      embedding: queryEmbedding,
      limit: 3,
    });

    console.log(describeResults(allResults));

    assert(allResults.length === 3, 'A busca deveria retornar três chunks.');
    assert(
      allResults[0]?.chunkId === chunkA.id,
      'O chunk mais próximo deveria ser o A.',
    );
    assert(
      allResults[1]?.chunkId === chunkB.id,
      'O segundo chunk mais próximo deveria ser o B.',
    );
    assert(
      allResults[2]?.chunkId === chunkC.id,
      'O terceiro chunk mais próximo deveria ser o C.',
    );
    assert(
      closeTo(allResults[0].similarity, 0.8),
      'A similaridade do chunk A deveria ser próxima de 0,8.',
    );
    assert(
      closeTo(allResults[1].similarity, 0.6),
      'A similaridade do chunk B deveria ser próxima de 0,6.',
    );
    assert(
      closeTo(allResults[2].similarity, 0),
      'A similaridade do chunk C deveria ser próxima de 0.',
    );

    console.log('Filtrando por base de conhecimento...');

    const baseResults = await searchSimilarChunksByEmbedding({
      embedding: queryEmbedding,
      knowledgeBaseId: baseA.id,
      limit: 10,
    });

    console.log(describeResults(baseResults));

    assert(
      baseResults.length === 2 &&
        baseResults.every((result) => result.knowledgeBaseId === baseA.id),
      'O filtro por base deveria retornar apenas os chunks da base A.',
    );

    console.log('Filtrando por documento...');

    const documentResults = await searchSimilarChunksByEmbedding({
      embedding: queryEmbedding,
      documentId: documentB.id,
      limit: 10,
    });

    console.log(describeResults(documentResults));

    assert(
      documentResults.length === 1 && documentResults[0]?.chunkId === chunkC.id,
      'O filtro por documento deveria retornar apenas o chunk C.',
    );

    console.log('Aplicando similaridade mínima...');

    const thresholdResults = await searchSimilarChunksByEmbedding({
      embedding: queryEmbedding,
      minSimilarity: 0.7,
      limit: 10,
    });

    console.log(describeResults(thresholdResults));

    assert(
      thresholdResults.length === 1 &&
        thresholdResults[0]?.chunkId === chunkA.id,
      'Com similaridade mínima 0,7 apenas o chunk A deveria retornar.',
    );

    console.log('Teste determinístico concluído com sucesso.');

    await cleanup();

    const textQuery = process.env.TEST_QUERY;

    if (textQuery) {
      console.log(`\nBuscando por texto: "${textQuery}"`);

      const textResults = await searchSimilarChunksByText(textQuery, {
        limit: Number(process.env.TEST_LIMIT ?? 5),
      });

      if (textResults.length === 0) {
        console.log(
          'Nenhum chunk encontrado. Cadastre documentos com embeddings para testar a busca real.',
        );
      } else {
        console.log(describeResults(textResults));
      }
    } else {
      console.log(
        '\nDefina TEST_QUERY para testar também a busca por texto (usa a NVIDIA).',
      );
    }
  } catch (error) {
    console.error(
      'Erro no teste de busca:',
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
