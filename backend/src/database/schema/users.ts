import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', [
  'customer',
  'driver',
  'support',
  'admin',
]);
export const userStatus = pgEnum('user_status', ['active', 'blocked']);
export type UserRole = (typeof userRole.enumValues)[number];

export const users = pgTable(
  'users',
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    /** Dạng quốc tế, ví dụ +84901234567. */
    phone: text().unique(),
    /** Luôn là chữ thường. */
    email: text().unique(),
    passwordHash: text('password_hash'),
    fullName: text('full_name'),
    status: userStatus().notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      'users_contact',
      sql`${t.phone} IS NOT NULL OR ${t.email} IS NOT NULL`,
    ),
    check('users_email_lower', sql`${t.email} = lower(${t.email})`),
  ],
);

export const userRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: userRole().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

/** Mã 2 lớp của tài khoản quản trị. */
export const userTotp = pgTable('user_totp', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  secretEncrypted: text('secret_encrypted').notNull(),
  /** Chặn dùng lại một mã đã đăng nhập thành công. */
  lastUsedStep: bigint('last_used_step', { mode: 'number' }),
});
