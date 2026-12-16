import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';

export interface DisposableDatabaseAttestation {
  databaseName: string;
  nonce: string;
  connectionString: string;
}

const DATABASE_NAME_PATTERN = /^omnia_knowledge_test_[a-f0-9]{12}$/;
const NONCE_PATTERN = /^[a-f0-9]{48}$/;

/**
 * Database-writing tests require the one-time attestation produced by
 * run-isolated-postgres-test.ts. An opt-in environment marker alone is never
 * accepted as proof of isolation.
 */
export async function assertDisposableKnowledgeDatabase(
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (env.KNOWLEDGE_TEST_DATABASE !== '1') {
    throw new Error(
      'Este teste só pode ser iniciado pelo harness PostgreSQL descartável.',
    );
  }

  const connectionString = env.DATABASE_URL;
  const databaseName = env.KNOWLEDGE_TEST_DATABASE_NAME;
  const nonce = env.KNOWLEDGE_TEST_DATABASE_NONCE;
  if (!connectionString || !databaseName || !nonce) {
    throw new Error(
      'Atestado de banco descartável ausente; nenhuma conexão foi aberta.',
    );
  }
  if (!DATABASE_NAME_PATTERN.test(databaseName) || !NONCE_PATTERN.test(nonce)) {
    throw new Error(
      'Atestado de banco descartável inválido; nenhuma conexão foi aberta.',
    );
  }

  const url = new URL(connectionString);
  if (url.hostname !== '127.0.0.1' || url.pathname.slice(1) !== databaseName) {
    throw new Error(
      'O destino não corresponde ao PostgreSQL local descartável; operação recusada.',
    );
  }

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 3000,
  });
  try {
    const result = await pool.query<{
      database_name: string;
      database_comment: string | null;
    }>(`
      SELECT current_database() AS database_name,
        shobj_description(oid, 'pg_database') AS database_comment
      FROM pg_database WHERE datname = current_database()
    `);
    const row = result.rows[0];
    if (
      row?.database_name !== databaseName ||
      row.database_comment !== `omnia-knowledge-test:${nonce}`
    ) {
      throw new Error(
        'O banco não contém o atestado efêmero do harness; operação recusada.',
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('atestado'))
      throw error;
    throw new Error(
      'Não foi possível comprovar o isolamento do banco; operação recusada.',
    );
  } finally {
    await pool.end();
  }
}

export function createTestAttestationNonce(): string {
  return randomBytes(24).toString('hex');
}
