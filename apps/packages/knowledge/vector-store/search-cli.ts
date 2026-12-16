import 'dotenv/config';
import { closeDb } from '../src/db/index.js';
import { searchSimilarChunksByText } from './similarity-search.js';
import { resolveKnowledgePublications } from '../rag/publication-resolver.js';

async function main() {
  const query =
    process.argv.slice(2).join(' ').trim() || process.env.SEARCH_QUERY?.trim();

  if (!query) {
    console.error('Uso: npm run search -- "sua pergunta"');
    process.exitCode = 1;
    return;
  }

  const limit = Number(process.env.SEARCH_LIMIT ?? 5);
  const minSimilarity = process.env.SEARCH_MIN_SIMILARITY
    ? Number(process.env.SEARCH_MIN_SIMILARITY)
    : undefined;

  const results = await searchSimilarChunksByText(query, {
    publications: await resolveKnowledgePublications(),
    limit,
    minSimilarity,
  });

  console.log(`\nConsulta: ${query}\n`);

  if (results.length === 0) {
    console.log('Nenhum chunk encontrado.');
    return;
  }

  results.forEach((result, index) => {
    console.log(
      `${index + 1}. similaridade ${result.similarity.toFixed(4)} | ` +
        `${result.documentTitle} | chunk ${result.chunkIndex}`,
    );
    console.log(`   ${result.content.replace(/\s+/g, ' ').slice(0, 220)}`);
    console.log();
  });
}

main()
  .catch((error) => {
    console.error(
      'Erro na busca:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
