import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { appError } from '../../common/app-error.js';
import { ENV, type Env } from '../../config/env.js';
import { DATABASE, type Database } from '../../database/database.module.js';
import {
  auditLogs,
  userRoles,
  users,
  userTotp,
} from '../../database/schema/index.js';
import { AuditService } from '../audit/audit.service.js';
import { verifyPassword } from './password.js';
import { decrypt } from './secret-box.js';
import { matchTotp } from './totp.js';

const FAILED = 'admin.login_failed';
const MAX_FAILED_PER_IP = 5;
/** Cao hơn, để kẻ lạ khó khóa quản trị viên thật chỉ bằng cách nhập sai. */
const MAX_FAILED_PER_EMAIL = 50;

@Injectable()
export class AdminLoginService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  async verify(
    email: string,
    password: string,
    code: string,
    ip: string,
  ): Promise<string> {
    await this.checkFailures(email, ip);

    const [account] = await this.db
      .select({ user: users, totp: userTotp })
      .from(users)
      .innerJoin(userTotp, eq(userTotp.userId, users.id))
      .where(
        and(
          eq(users.email, email),
          eq(users.status, 'active'),
          inArray(
            users.id,
            this.db
              .select({ id: userRoles.userId })
              .from(userRoles)
              .where(inArray(userRoles.role, ['admin', 'support'])),
          ),
        ),
      );
    const passwordOk = await verifyPassword(
      password,
      account?.user.passwordHash,
    );
    if (account && passwordOk && (await this.useTotp(account.totp, code))) {
      await this.audit.write({
        actorUserId: account.user.id,
        action: 'admin.login',
        target: account.user.id,
        ip,
      });
      return account.user.id;
    }

    await this.audit.write({ action: FAILED, target: email, ip });
    // Không nói sai ở đâu, để người dò không biết đã đúng phần nào.
    throw appError(
      401,
      'INVALID_CREDENTIALS',
      'Email, mật khẩu hoặc mã 2 lớp không đúng',
    );
  }

  private async useTotp(
    totp: typeof userTotp.$inferSelect,
    code: string,
  ): Promise<boolean> {
    const secret = decrypt(
      this.env.TOTP_ENCRYPTION_KEY,
      totp.secretEncrypted,
      totp.userId,
    );
    const step = matchTotp(secret, code);
    if (step === null) return false;
    const updated = await this.db
      .update(userTotp)
      .set({ lastUsedStep: step })
      .where(
        and(
          eq(userTotp.userId, totp.userId),
          or(isNull(userTotp.lastUsedStep), lt(userTotp.lastUsedStep, step)),
        ),
      )
      .returning({ userId: userTotp.userId });
    return updated.length > 0;
  }

  private async checkFailures(email: string, ip: string): Promise<void> {
    const [failures] = await this.db
      .select({
        total: count(),
        fromIp: sql<number>`count(*) FILTER (WHERE ${auditLogs.ip} = ${ip}::inet)::int`,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, FAILED),
          eq(auditLogs.target, email),
          gt(auditLogs.createdAt, sql`now() - interval '15 minutes'`),
        ),
      );
    if (
      failures.fromIp >= MAX_FAILED_PER_IP ||
      failures.total >= MAX_FAILED_PER_EMAIL
    ) {
      throw appError(
        429,
        'LOGIN_LOCKED',
        'Đăng nhập sai quá nhiều lần, hãy thử lại sau 15 phút',
      );
    }
  }
}
