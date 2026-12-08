import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('A variável DATABASE_URL não está configurada.');
}

const pool = new Pool({
  connectionString: databaseUrl,
  max: 10,
});

pool.on('error', (error: Error) => {
  console.error('[Knowledge DB] Erro em conexão ociosa:', error.message);
});

export const db = drizzle(pool);

export async function closeDb(): Promise<void> {
  await pool.end();
}
