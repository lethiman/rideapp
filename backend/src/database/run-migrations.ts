import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

const MIGRATION_LOCK = 7_240_001;

export async function runMigrations(databaseUrl: string): Promise<void> {
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5_000,
  });
  await client.connect();
  try {
    // Hai máy chủ cùng deploy thì chạy lần lượt, không chạy chồng lên nhau.
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await migrate(drizzle(client), {
      migrationsFolder: join(import.meta.dirname, '../../drizzle'),
    });
  } finally {
    // Đóng kết nối cũng nhả khóa.
    await client.end();
  }
}
