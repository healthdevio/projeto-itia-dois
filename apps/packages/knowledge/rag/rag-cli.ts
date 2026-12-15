import 'dotenv/config';
import { closeDb } from '../src/db/index.js';
import { retrieveRagContext } from './index.js';
import { resolveKnowledgePublications } from './publication-resolver.js';

function envNumber(name: string): number | undefined {
  const raw = process.env[name]?.trim();

  if (!raw) {
    return undefined;
  }

  const value = Number(raw);

  if (!Number.isFinite(value)) {
    throw new Error(`${name} deve ser um número.`);
  }

  return value;
}

function envText(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const query =
    args
      .filter((arg) => arg !== '--json')
      .join(' ')
      .trim() || envText('RAG_QUERY');

  if (!query) {
    console.error('Uso: npm run rag -- "sua pergunta" [--json]');
    process.exitCode = 1;
    return;
  }

  const result = await retrieveRagContext(query, {
    publications: await resolveKnowledgePublications(),
    limit: envNumber('RAG_LIMIT'),
    minSimilarity: envNumber('RAG_MIN_SIMILARITY'),
    maxContextChars: envNumber('RAG_MAX_CONTEXT_CHARS'),
    maxChunksPerDocument: envNumber('RAG_MAX_CHUNKS_PER_DOCUMENT'),
    documentId: envText('RAG_DOCUMENT_ID'),
  });

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`\nConsulta: ${result.query}\n`);

  if (result.sources.length === 0) {
    console.log('Nenhum conteúdo relevante encontrado.');
    console.log(`Tempo: ${result.durationMs}ms`);
    return;
  }

  console.log(result.context);

  console.log('\nFontes:');
  for (const source of result.sources) {
    const truncation = source.truncated ? ', truncado' : '';
    console.log(
      `  ${source.rank}. ${source.documentTitle} — similaridade ` +
        `${source.similarity.toFixed(4)} (${source.chars} chars${truncation})`,
    );
  }

  console.log(
    `\n${result.stats.included}/${result.stats.candidates} chunks usados · ` +
      `${result.stats.contextChars}/${result.stats.maxContextChars} chars · ` +
      `${result.durationMs}ms`,
  );
}

main()
  .catch((error) => {
    console.error(
      'Erro no fluxo RAG:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
