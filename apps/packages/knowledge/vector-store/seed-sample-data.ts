import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import {
  generateEmbedding,
  embeddingProvider,
} from '../embeddings/nvidia-embeddings.js';
import { closeDb, db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';

const SAMPLE_BASE_NAME = 'Amostras Omnia';
const SAMPLES_DIR = fileURLToPath(new URL('../samples/', import.meta.url));

function titleFromFilename(filename: string): string {
  return filename
    .replace(/\.txt$/i, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function titleFromContent(content: string, filename: string): string {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);

  return firstLine || titleFromFilename(filename);
}

function splitLongBlock(block: string, maxLength: number): string[] {
  if (block.length <= maxLength) {
    return [block];
  }

  const sentences = block.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (current && `${current} ${sentence}`.length > maxLength) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = `${current} ${sentence}`.trim();
    }
  }

  if (current) {
    chunks.push(current.trim());
  }

  return chunks;
}

function buildChunks(title: string, content: string): string[] {
  const blocks = content
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  if (blocks.length > 1 && blocks[0]?.toLowerCase() === title.toLowerCase()) {
    blocks.splice(0, 2, `${blocks[0]}\n\n${blocks[1]}`);
  }

  return blocks.flatMap((block) => splitLongBlock(block, 1200));
}

async function main() {
  if (embeddingProvider() === 'nvidia' && !process.env.NVIDIA_API_KEY) {
    throw new Error(
      'NVIDIA_API_KEY não configurada. Crie apps/packages/knowledge/.env com a chave.',
    );
  }

  const files = (await readdir(SAMPLES_DIR))
    .filter((file) => file.endsWith('.txt'))
    .sort();

  if (files.length === 0) {
    throw new Error(`Nenhum arquivo .txt encontrado em ${SAMPLES_DIR}.`);
  }

  console.log(`Removendo dados anteriores da base "${SAMPLE_BASE_NAME}"...`);

  await db
    .delete(knowledgeBases)
    .where(eq(knowledgeBases.name, SAMPLE_BASE_NAME));

  const [base] = await db
    .insert(knowledgeBases)
    .values({
      name: SAMPLE_BASE_NAME,
      description:
        'Base temporária com arquivos de exemplo para testar a busca.',
    })
    .returning();

  if (!base) {
    throw new Error('Não foi possível criar a base de exemplo.');
  }

  let totalChunks = 0;

  for (const file of files) {
    const content = await readFile(join(SAMPLES_DIR, file), 'utf8');
    const title = titleFromContent(content, file);
    const chunks = buildChunks(title, content);

    const [document] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: base.id,
        title,
        source: file,
        content,
        metadata: { sample: true, file },
      })
      .returning();

    if (!document) {
      throw new Error(`Não foi possível criar o documento para ${file}.`);
    }

    console.log(`\n${file} — ${chunks.length} chunk(s)`);

    for (const [chunkIndex, chunkContent] of chunks.entries()) {
      const embedding = await generateEmbedding(chunkContent, 'passage');

      await db.insert(knowledgeChunks).values({
        documentId: document.id,
        content: chunkContent,
        chunkIndex,
        metadata: { sample: true, file },
        embedding,
      });

      totalChunks += 1;
      console.log(`  chunk ${chunkIndex}: ${chunkContent.slice(0, 70)}...`);
    }
  }

  console.log(
    `\nPronto: ${files.length} documento(s) e ${totalChunks} chunk(s) na base "${SAMPLE_BASE_NAME}".`,
  );
}

main()
  .catch((error) => {
    console.error(
      'Erro ao popular os exemplos:',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
