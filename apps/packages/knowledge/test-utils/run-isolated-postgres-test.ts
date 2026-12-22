import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const knowledgeRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(knowledgeRoot, '../../..');
const chatBackRoot = resolve(repoRoot, 'apps/chat-back');
const tsxCli = resolve(chatBackRoot, 'node_modules/tsx/dist/cli.mjs');
const migrationRunner = resolve(chatBackRoot, 'src/db/migrate-knowledge.ts');
const migrationFolder = resolve(knowledgeRoot, 'drizzle');

const testFiles: Record<string, string> = {
  uploads: resolve(chatBackRoot, 'test/services/knowledge/isolated-uploads.ts'),
  security: resolve(knowledgeRoot, 'vector-store/test-secure-retrieval.ts'),
  ingestion: resolve(knowledgeRoot, 'ingestion/test-ingest.ts'),
  release: resolve(knowledgeRoot, 'rag/test-release-concurrency.ts'),
  rag: resolve(knowledgeRoot, 'rag/test-rag-flow.ts'),
  similarity: resolve(knowledgeRoot, 'vector-store/test-similarity-search.ts'),
  'message-flow': resolve(
    chatBackRoot,
    'test/services/message-processing/knowledge-flow.integration.test.ts',
  ),
  'conversation-concurrency': resolve(
    chatBackRoot,
    'test/repositories/conversation-concurrency.postgres.test.ts',
  ),
  'agent-config': resolve(
    chatBackRoot,
    'test/services/knowledge/agent-config.postgres.test.ts',
  ),
};

function run(
  command: string,
  args: string[],
  options: {
    cwd: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
  },
): string {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (output.trim()) process.stdout.write(output);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} terminou com status ${result.status ?? 'desconhecido'}.`,
    );
  }
  return result.stdout.trim();
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, milliseconds));
}

async function waitUntilPostgresReady(
  container: string,
  nonce: string,
): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const probe = spawnSync(
      'docker',
      ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
      {
        cwd: repoRoot,
        env: process.env,
        encoding: 'utf8',
        timeout: 5000,
      },
    );
    if (probe.status === 0) return;
    if (probe.error) throw probe.error;
    await sleep(500);
  }
  throw new Error(`PostgreSQL descartável não iniciou (${nonce.slice(0, 8)}).`);
}

async function main(): Promise<void> {
  const testName = process.argv[2];
  const testFile = testName ? testFiles[testName] : undefined;
  if (!testFile) {
    throw new Error(
      `Informe um teste permitido: ${Object.keys(testFiles).join(', ')}.`,
    );
  }

  const suffix = randomBytes(6).toString('hex');
  const nonce = randomBytes(24).toString('hex');
  const container = `omnia-knowledge-test-${suffix}`;
  const databaseName = `omnia_knowledge_test_${suffix}`;
  let containerCreated = false;

  try {
    run(
      'docker',
      [
        'run',
        '--rm',
        '-d',
        '--name',
        container,
        '--label',
        'omnia.knowledge.test=disposable',
        '-p',
        '127.0.0.1::5432',
        '-e',
        `POSTGRES_PASSWORD=${nonce}`,
        '-e',
        'POSTGRES_DB=postgres',
        'pgvector/pgvector:pg16',
      ],
      { cwd: repoRoot, env: process.env, timeoutMs: 120_000 },
    );
    containerCreated = true;

    const mapping = run('docker', ['port', container, '5432/tcp'], {
      cwd: repoRoot,
      env: process.env,
    }).split(/\r?\n/)[0];
    const port = mapping?.match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    if (!port)
      throw new Error('Docker não publicou PostgreSQL apenas em loopback.');

    await waitUntilPostgresReady(container, nonce);
    run(
      'docker',
      [
        'exec',
        container,
        'psql',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        `CREATE DATABASE ${databaseName}`,
      ],
      { cwd: repoRoot, env: process.env },
    );
    run(
      'docker',
      [
        'exec',
        container,
        'psql',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        `COMMENT ON DATABASE ${databaseName} IS 'omnia-knowledge-test:${nonce}'`,
      ],
      { cwd: repoRoot, env: process.env },
    );

    const databaseUrl = `postgresql://postgres:${nonce}@127.0.0.1:${port}/${databaseName}`;
    const cleanEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DOTENV_CONFIG_PATH: '/dev/null',
    };
    delete cleanEnv.KNOWLEDGE_TEST_DATABASE;
    delete cleanEnv.KNOWLEDGE_TEST_DATABASE_NAME;
    delete cleanEnv.KNOWLEDGE_TEST_DATABASE_NONCE;
    delete cleanEnv.TEST_QUERY;
    delete cleanEnv.NVIDIA_API_KEY;
    delete cleanEnv.OPENAI_API_KEY;
    delete cleanEnv.ANTHROPIC_API_KEY;

    if (
      testName === 'uploads' ||
      testName === 'message-flow' ||
      testName === 'conversation-concurrency' ||
      testName === 'agent-config'
    ) {
      run(
        process.execPath,
        [tsxCli, resolve(chatBackRoot, 'src/db/migrate.ts')],
        {
          cwd: chatBackRoot,
          env: {
            ...cleanEnv,
            MIGRATIONS_FOLDER: resolve(chatBackRoot, 'drizzle'),
          },
        },
      );
    }

    if (testName !== 'conversation-concurrency') {
      run(process.execPath, [tsxCli, migrationRunner], {
        cwd: repoRoot,
        env: {
          ...cleanEnv,
          KNOWLEDGE_MIGRATIONS_FOLDER: migrationFolder,
        },
      });
    }

    run(process.execPath, [tsxCli, '--test', testFile], {
      cwd:
        testName === 'uploads' ||
        testName === 'message-flow' ||
        testName === 'conversation-concurrency' ||
        testName === 'agent-config'
          ? chatBackRoot
          : knowledgeRoot,
      env: {
        ...cleanEnv,
        ...(testName === 'conversation-concurrency'
          ? { POSTGRES_INTEGRATION_TESTS: '1' }
          : {}),
        KNOWLEDGE_TEST_DATABASE: '1',
        KNOWLEDGE_TEST_DATABASE_NAME: databaseName,
        KNOWLEDGE_TEST_DATABASE_NONCE: nonce,
      },
    });
  } finally {
    if (containerCreated) {
      try {
        run('docker', ['rm', '-f', container], {
          cwd: repoRoot,
          env: process.env,
          timeoutMs: 30_000,
        });
      } catch (error) {
        process.stderr.write(
          'Falha ao descartar PostgreSQL temporário; remova somente o container desta execução.\n',
        );
        throw error;
      }
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
