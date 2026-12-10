/**
 * Aplicação das migrations do pacote Knowledge.
 *
 * O Core aplica as próprias migrations no schema `drizzle_core`; o Knowledge
 * usa o schema padrão `drizzle`. Este runner roda no mesmo entrypoint, depois
 * das migrations do Core, para que um banco novo já suba com as tabelas de
 * conhecimento.
 *
 * Antes de migrar, garante a extensão `vector`: a migration 0007 adiciona uma
 * coluna `vector(2048)`, mas a 0008 só cria a extensão depois. Sem este passo,
 * um banco vazio falha na 0007 com "type vector does not exist".
 */

import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

config();

const url = process.env.DATABASE_URL;

if (!url) {
  console.error(
    '[Knowledge] DATABASE_URL não definida. Configure-a no ambiente antes de aplicar as migrations.',
  );
  process.exit(1);
}

const pool = new Pool({ connectionString: url, max: 1 });

try {
  await pool.query('CREATE EXTENSION IF NOT EXISTS vector');

  await migrate(drizzle(pool), {
    migrationsFolder:
      process.env.KNOWLEDGE_MIGRATIONS_FOLDER ?? './knowledge-drizzle',
    migrationsSchema: 'drizzle',
  });

  console.log('[Knowledge] Migrations aplicadas (schema drizzle).');
  await pool.end();
  process.exit(0);
} catch (error) {
  console.error(
    '[Knowledge] Falha ao aplicar migrations:',
    error instanceof Error ? error.message : String(error),
  );

  if (error instanceof Error && error.cause) {
    console.error(
      '[Knowledge] Causa:',
      error.cause instanceof Error
        ? error.cause.message
        : typeof error.cause === 'string'
          ? error.cause
          : JSON.stringify(error.cause),
    );
  }

  await pool.end();
  process.exit(1);
}
