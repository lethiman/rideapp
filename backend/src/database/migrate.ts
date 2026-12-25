import { loadEnv } from '../config/env.js';
import { runMigrations } from './run-migrations.js';

try {
  await runMigrations(loadEnv().DATABASE_URL);
  console.log('Migration đã chạy xong.');
} catch (error) {
  console.error('Migration thất bại:', error);
  process.exitCode = 1;
}
