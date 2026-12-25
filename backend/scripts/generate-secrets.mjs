// Thêm các khóa bí mật còn thiếu vào .env. Không in ra và không đổi khóa đã có.
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const NAMES = ['JWT_SECRET', 'OTP_SECRET', 'TOTP_ENCRYPTION_KEY'];

if (!existsSync('.env')) {
  console.error('Chưa có file .env. Hãy chạy: Copy-Item .env.example .env');
  process.exit(1);
}
const current = readFileSync('.env', 'utf8');
const missing = NAMES.filter(
  (name) => !new RegExp(`^${name}=`, 'm').test(current),
);
if (missing.length) {
  const lines = missing.map(
    (name) => `${name}=${randomBytes(32).toString('base64url')}`,
  );
  appendFileSync('.env', `\n${lines.join('\n')}\n`);
  console.log(`Đã thêm vào .env: ${missing.join(', ')}`);
} else {
  console.log('File .env đã có đủ khóa bí mật.');
}
