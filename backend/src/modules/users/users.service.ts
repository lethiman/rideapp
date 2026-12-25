import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { appError } from '../../common/app-error.js';
import { DATABASE, type Database } from '../../database/database.module.js';
import {
  userRoles,
  users,
  type UserRole,
} from '../../database/schema/index.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.decorators.js';
import { SessionsService } from '../auth/sessions.service.js';
import type { listUsersSchema } from './users.schemas.js';

/** Liệt kê từng cột, để mật khẩu băm không bao giờ lọt ra API. */
const publicColumns = {
  id: users.id,
  phone: users.phone,
  email: users.email,
  fullName: users.fullName,
  status: users.status,
  createdAt: users.createdAt,
  roles: sql<UserRole[]>`ARRAY(
    SELECT ${userRoles.role}::text FROM ${userRoles}
    WHERE ${userRoles.userId} = ${users.id} ORDER BY 1
  )`,
};

@Injectable()
export class UsersService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
  ) {}

  async get(id: string) {
    const [user] = await this.db
      .select(publicColumns)
      .from(users)
      .where(eq(users.id, id));
    if (!user) {
      throw appError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
    }
    return user;
  }

  async list({ phone, cursor, limit }: z.infer<typeof listUsersSchema>) {
    const items = await this.db
      .select(publicColumns)
      .from(users)
      .where(
        and(
          phone ? eq(users.phone, phone) : undefined,
          cursor ? lt(users.id, cursor) : undefined,
        ),
      )
      .orderBy(desc(users.id))
      .limit(limit + 1);
    const hasMore = items.length > limit;
    const page = items.slice(0, limit);
    return { items: page, nextCursor: hasMore ? page.at(-1)!.id : null };
  }

  async setStatus(
    id: string,
    status: 'active' | 'blocked',
    actor: AuthUser,
    ip: string,
    reason?: string,
  ) {
    if (id === actor.id) {
      throw appError(409, 'CANNOT_BLOCK_SELF', 'Không thể tự khóa chính mình');
    }
    await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(users)
        .set({ status })
        .where(eq(users.id, id))
        .returning({ id: users.id });
      if (!updated.length) {
        throw appError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng');
      }
      if (status === 'blocked') {
        await this.sessions.revokeAll(id, 'blocked', tx);
      }
      await this.audit.write(
        {
          actorUserId: actor.id,
          action: status === 'blocked' ? 'user.block' : 'user.unblock',
          target: id,
          ip,
          metadata: reason ? { reason } : undefined,
        },
        tx,
      );
    });
    return this.get(id);
  }
}
