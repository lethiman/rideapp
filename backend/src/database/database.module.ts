import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { ENV, type Env } from '../config/env.js';
import * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;

/** Token để inject Drizzle: `@Inject(DATABASE) db: Database`. */
export const DATABASE = Symbol('DATABASE');
export const PG_POOL = Symbol('PG_POOL');

function createPool(env: Env): Pool {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 30_000,
    // Câu lệnh treo hoặc transaction bị bỏ quên không được giữ khóa mãi.
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 10_000,
    application_name: 'ride-backend',
  });
  // Thiếu listener này, mất kết nối CSDL lúc rảnh sẽ làm sập tiến trình.
  const logger = new Logger('Database');
  pool.on('error', (err) => logger.error(err));
  return pool;
}

@Injectable()
class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    { provide: PG_POOL, inject: [ENV], useFactory: createPool },
    {
      provide: DATABASE,
      inject: [PG_POOL],
      useFactory: (pool: Pool): Database => drizzle(pool, { schema }),
    },
    PoolCloser,
  ],
  exports: [DATABASE, PG_POOL],
})
export class DatabaseModule {}
