import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import * as schema from '../database/schema/index.js';
import { base32 } from '../modules/auth/totp.js';
import { saveAdmin } from './save-admin.js';

const USAGE =
  'Cách dùng: npm run admin:create -- email@cong-ty.vn [--role support] [--reset]';

/** Không in mật khẩu ra màn hình và không nhận qua tham số dòng lệnh. */
async function askPassword(): Promise<string> {
  const muted = new Writable({ write: (_chunk, _enc, done) => done() });
  const rl = createInterface({
    input: process.stdin,
    output: muted,
    terminal: process.stdin.isTTY,
  });
  const lines = rl[Symbol.asyncIterator]();
  try {
    process.stdout.write(
      'Mật khẩu mới (ít nhất 12 ký tự, không hiện khi gõ): ',
    );
    const first = String((await lines.next()).value ?? '');
    process.stdout.write('\nNhập lại mật khẩu: ');
    const second = String((await lines.next()).value ?? '');
    process.stdout.write('\n');
    if (first !== second) throw new Error('Hai lần nhập không giống nhau.');
    if (first.length < 12 || first.length > 200) {
      throw new Error('Mật khẩu phải dài từ 12 đến 200 ký tự.');
    }
    return first;
  } finally {
    rl.close();
  }
}

async function run(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      role: { type: 'string', default: 'admin' },
      reset: { type: 'boolean', default: false },
    },
  });
  const email = z.email().safeParse(positionals[0]?.trim().toLowerCase());
  const role = z.enum(['admin', 'support']).safeParse(values.role);
  if (!email.success || !role.success) throw new Error(USAGE);

  const env = loadEnv();
  const password = await askPassword();
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });
  try {
    const secret = await saveAdmin(
      drizzle(pool, { schema }),
      env.TOTP_ENCRYPTION_KEY,
      { email: email.data, role: role.data, password, reset: values.reset },
    );
    console.log(`
Đã lưu tài khoản ${email.data}.

Mở Google Authenticator (hoặc ứng dụng tương tự), chọn "Nhập khóa thiết lập":
  Tên tài khoản: ${email.data}
  Khóa:          ${base32(secret)}
  Loại:          Dựa trên thời gian

Khóa chỉ hiện một lần. Đừng gửi cho ai.`);
  } finally {
    await pool.end();
  }
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
