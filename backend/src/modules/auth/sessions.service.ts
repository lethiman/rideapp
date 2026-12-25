import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import { appError } from '../../common/app-error.js';
import { ENV, type Env } from '../../config/env.js';
import { DATABASE, type Database } from '../../database/database.module.js';
import {
  refreshTokens,
  sessions,
  userRoles,
  users,
  type ClientType,
  type UserRole,
} from '../../database/schema/index.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from './auth.decorators.js';

const ACCESS_SECONDS = 10 * 60;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** idle: hết hạn nếu không dùng. max: hết hạn dù vẫn dùng. */
const LIFETIME: Record<ClientType, { idle: number; max: number }> = {
  mobile: { idle: 30 * DAY, max: 180 * DAY },
  web: { idle: 2 * HOUR, max: 12 * HOUR },
};
/** App gọi trùng hoặc mất mạng ngay lúc làm mới thì không bị đăng xuất oan. */
const REUSE_GRACE_MS = 10_000;

const JWT_ISSUER = 'ride-backend';
const JWT_AUDIENCE = 'ride-api';

export interface ClientInfo {
  ip: string;
  userAgent?: string;
  deviceName?: string;
}

export interface IssuedTokens {
  accessToken: string;
  accessExpiresInSeconds: number;
  refreshToken: string;
  sessionExpiresAt: Date;
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('base64url');

const invalidRefresh = () =>
  appError(
    401,
    'INVALID_REFRESH_TOKEN',
    'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại',
  );

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  async create(
    userId: string,
    clientType: ClientType,
    client: ClientInfo,
  ): Promise<IssuedTokens> {
    return this.db.transaction(async (tx) => {
      const [session] = await tx
        .insert(sessions)
        .values({
          userId,
          clientType,
          deviceName: client.deviceName,
          userAgent: client.userAgent?.slice(0, 300),
          ip: client.ip,
          expiresAt: this.expiry(clientType, new Date()),
        })
        .returning();
      return this.issue(tx, session.id, userId, session.expiresAt);
    });
  }

  async refresh(token: string, clientType: ClientType): Promise<IssuedTokens> {
    const tokenHash = hashToken(token);
    const result = await this.db.transaction(async (tx) => {
      // Khóa dòng để hai yêu cầu cùng token được xử lý lần lượt.
      const [row] = await tx
        .select({ token: refreshTokens, session: sessions, user: users })
        .from(refreshTokens)
        .innerJoin(sessions, eq(sessions.id, refreshTokens.sessionId))
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .for('update', { of: [refreshTokens, sessions] });

      const now = new Date();
      if (
        !row ||
        row.session.clientType !== clientType ||
        row.session.revokedAt ||
        row.session.expiresAt <= now ||
        row.user.status !== 'active'
      ) {
        return null;
      }

      const { usedAt } = row.token;
      if (usedAt && now.getTime() - usedAt.getTime() > REUSE_GRACE_MS) {
        // Token cũ quay lại: có thể đã bị đánh cắp. Hủy phiên, và trả null thay
        // vì ném lỗi để transaction này được lưu.
        await this.revoke(tx, eq(sessions.id, row.session.id), 'token_reuse');
        await this.audit.write(
          {
            actorUserId: row.user.id,
            action: 'session.token_reuse',
            target: row.session.id,
          },
          tx,
        );
        return null;
      }

      if (!usedAt) {
        await tx
          .update(refreshTokens)
          .set({ usedAt: now })
          .where(eq(refreshTokens.tokenHash, tokenHash));
      }
      const expiresAt = this.expiry(clientType, row.session.createdAt);
      await tx
        .update(sessions)
        .set({ lastUsedAt: now, expiresAt })
        .where(eq(sessions.id, row.session.id));
      await tx
        .delete(refreshTokens)
        .where(
          and(
            eq(refreshTokens.sessionId, row.session.id),
            lt(refreshTokens.createdAt, new Date(now.getTime() - 30 * DAY)),
            ne(refreshTokens.tokenHash, tokenHash),
          ),
        );
      return this.issue(tx, row.session.id, row.user.id, expiresAt);
    });
    if (!result) throw invalidRefresh();
    return result;
  }

  /**
   * Chữ ký JWT loại token giả mà không cần hỏi CSDL. Sau đó phiên và vai trò
   * luôn được đọc từ CSDL, nên đăng xuất hay khóa tài khoản có hiệu lực ngay.
   */
  async authenticate(accessToken: string): Promise<AuthUser | null> {
    let sessionId: string;
    try {
      const { payload } = await jwtVerify(accessToken, this.env.JWT_SECRET, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        requiredClaims: ['sub', 'sid', 'exp'],
      });
      sessionId = String(payload.sid);
    } catch {
      return null;
    }
    const rows = await this.db
      .select({ userId: users.id, role: userRoles.role })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(
        and(
          eq(sessions.id, sessionId),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, sql`now()`),
          eq(users.status, 'active'),
        ),
      );
    if (!rows.length) return null;
    return {
      id: rows[0].userId,
      sessionId,
      roles: rows.map((r) => r.role).filter((r): r is UserRole => r !== null),
    };
  }

  async list(user: AuthUser) {
    const rows = await this.db
      .select({
        id: sessions.id,
        clientType: sessions.clientType,
        deviceName: sessions.deviceName,
        userAgent: sessions.userAgent,
        ip: sessions.ip,
        createdAt: sessions.createdAt,
        lastUsedAt: sessions.lastUsedAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, user.id),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, sql`now()`),
        ),
      )
      .orderBy(desc(sessions.lastUsedAt))
      .limit(100);
    return rows.map((row) => ({ ...row, current: row.id === user.sessionId }));
  }

  /** Chỉ hủy được phiên của chính mình. */
  async revokeOne(userId: string, sessionId: string): Promise<boolean> {
    const revoked = await this.revoke(
      this.db,
      and(eq(sessions.id, sessionId), eq(sessions.userId, userId)),
      'logout',
    );
    return revoked > 0;
  }

  async revokeAll(
    userId: string,
    reason: string,
    db: Pick<Database, 'update'> = this.db,
  ): Promise<number> {
    return this.revoke(db, eq(sessions.userId, userId), reason);
  }

  private async revoke(
    db: Pick<Database, 'update'>,
    where: ReturnType<typeof and>,
    reason: string,
  ): Promise<number> {
    const rows = await db
      .update(sessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(where, isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });
    return rows.length;
  }

  private expiry(clientType: ClientType, createdAt: Date): Date {
    const { idle, max } = LIFETIME[clientType];
    return new Date(Math.min(Date.now() + idle, createdAt.getTime() + max));
  }

  private async issue(
    tx: Tx,
    sessionId: string,
    userId: string,
    sessionExpiresAt: Date,
  ): Promise<IssuedTokens> {
    const refreshToken = randomBytes(32).toString('base64url');
    await tx
      .insert(refreshTokens)
      .values({ sessionId, tokenHash: hashToken(refreshToken) });
    const accessToken = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_SECONDS}s`)
      .sign(this.env.JWT_SECRET);
    return {
      accessToken,
      accessExpiresInSeconds: ACCESS_SECONDS,
      refreshToken,
      sessionExpiresAt,
    };
  }
}
