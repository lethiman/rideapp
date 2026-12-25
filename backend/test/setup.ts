import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { parseEnv, type Env } from '../src/config/env.js';

if (existsSync('.env')) process.loadEnvFile('.env');

/** Test chỉ được chạy trên CSDL có tên kết thúc bằng _test. */
export function testEnv(overrides: Record<string, string> = {}): Env {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Thiếu TEST_DATABASE_URL trong file .env');
  if (!new URL(url).pathname.endsWith('_test')) {
    throw new Error(
      'Tên CSDL trong TEST_DATABASE_URL phải kết thúc bằng _test',
    );
  }
  return parseEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: url,
    JWT_SECRET: randomBytes(32).toString('base64url'),
    OTP_SECRET: randomBytes(32).toString('base64url'),
    TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64url'),
    ...overrides,
  });
}
