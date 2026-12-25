import { sql } from 'drizzle-orm';
import {
  check,
  index,
  inet,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

export const clientType = pgEnum('client_type', ['mobile', 'web']);
export type ClientType = (typeof clientType.enumValues)[number];

/** Mỗi lần đăng nhập trên một thiết bị là một dòng. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientType: clientType('client_type').notNull(),
    deviceName: text('device_name'),
    userAgent: text('user_agent'),
    ip: inet(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason'),
  },
  (t) => [
    index('sessions_active_user')
      .on(t.userId)
      .where(sql`${t.revokedAt} IS NULL`),
  ],
);

/** Giữ cả token đã dùng để phát hiện token bị đánh cắp và dùng lại. */
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => [index('refresh_tokens_session').on(t.sessionId, t.createdAt)],
);

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    /** Mỗi mã gửi tới đúng một nơi: số điện thoại hoặc email. */
    phone: text(),
    email: text(),
    codeHash: text('code_hash').notNull(),
    attempts: smallint().notNull().default(0),
    ip: inet(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
  },
  (t) => [
    index('otp_challenges_phone').on(t.phone, t.createdAt),
    index('otp_challenges_email').on(t.email, t.createdAt),
    index('otp_challenges_ip').on(t.ip, t.createdAt),
    check(
      'otp_challenges_target',
      sql`num_nonnulls(${t.phone}, ${t.email}) = 1`,
    ),
  ],
);

/** Nhật ký thao tác quan trọng. Chỉ thêm, không sửa. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    action: text().notNull(),
    target: text(),
    ip: inet(),
    metadata: jsonb().$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index('audit_logs_lookup').on(t.action, t.target, t.createdAt)],
);
