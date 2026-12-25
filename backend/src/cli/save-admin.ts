import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.module.js';
import {
  auditLogs,
  sessions,
  userRoles,
  users,
  userTotp,
  type UserRole,
} from '../database/schema/index.js';
import { hashPassword } from '../modules/auth/password.js';
import { encrypt } from '../modules/auth/secret-box.js';
import { generateTotpSecret } from '../modules/auth/totp.js';

export interface AdminInput {
  email: string;
  password: string;
  role: Extract<UserRole, 'admin' | 'support'>;
  /** Đặt lại mật khẩu và mã 2 lớp của tài khoản đã có. */
  reset: boolean;
}

/** Trả về khóa 2 lớp; khóa chỉ hiện đúng một lần này. */
export async function saveAdmin(
  db: Database,
  encryptionKey: Buffer,
  { email, password, role, reset }: AdminInput,
): Promise<Buffer> {
  const secret = generateTotpSecret();
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .for('update');
    if (existing && !reset) {
      throw new Error('Email đã tồn tại. Thêm --reset nếu muốn đặt lại.');
    }
    if (existing) {
      const roles = await tx
        .select({ role: userRoles.role })
        .from(userRoles)
        .where(eq(userRoles.userId, existing.id));
      if (!roles.some((r) => r.role === 'admin' || r.role === 'support')) {
        throw new Error('Email này là của khách hàng, hãy dùng email khác.');
      }
    }
    if (!existing && reset)
      throw new Error('Không có tài khoản này để đặt lại.');

    let userId = existing?.id;
    if (userId) {
      // Đặt lại không đổi vai trò, nhưng đăng xuất mọi thiết bị.
      await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
      await tx
        .update(sessions)
        .set({ revokedAt: sql`now()`, revokeReason: 'credentials_reset' })
        .where(
          sql`${sessions.userId} = ${userId} AND ${sessions.revokedAt} IS NULL`,
        );
    } else {
      const [created] = await tx
        .insert(users)
        .values({ email, passwordHash })
        .returning({ id: users.id });
      userId = created.id;
      await tx.insert(userRoles).values({ userId, role });
    }
    const secretEncrypted = encrypt(encryptionKey, secret, userId);
    await tx
      .insert(userTotp)
      .values({ userId, secretEncrypted })
      .onConflictDoUpdate({
        target: userTotp.userId,
        set: { secretEncrypted, lastUsedStep: null },
      });
    await tx.insert(auditLogs).values({
      action: reset ? 'admin.credentials_reset' : 'admin.create',
      target: userId,
      metadata: { source: 'cli' },
    });
  });
  return secret;
}
