import { Inject, Injectable } from '@nestjs/common';
import { DATABASE, type Database } from '../../database/database.module.js';
import { auditLogs } from '../../database/schema/index.js';

@Injectable()
export class AuditService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Truyền `tx` khi nhật ký phải cùng thành công hoặc thất bại với thao tác. */
  async write(
    entry: typeof auditLogs.$inferInsert,
    tx: Pick<Database, 'insert'> = this.db,
  ): Promise<void> {
    await tx.insert(auditLogs).values(entry);
  }
}
