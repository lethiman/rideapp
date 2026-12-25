import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// RFC 6238 với thiết lập mặc định của Google Authenticator: SHA-1, 30 giây, 6 số.
const STEP_SECONDS = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): Buffer {
  return randomBytes(20);
}

export function base32(data: Buffer): string {
  const bits = [...data].map((b) => b.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? [])
    .map((chunk) => ALPHABET[parseInt(chunk.padEnd(5, '0'), 2)])
    .join('');
}

export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

export function currentStep(now = Date.now()): number {
  return Math.floor(now / 1000 / STEP_SECONDS);
}

/** Trả về bước thời gian khớp, chấp nhận đồng hồ lệch 30 giây mỗi phía. */
export function matchTotp(
  secret: Buffer,
  code: string,
  now = Date.now(),
): number | null {
  const step = currentStep(now);
  for (const candidate of [step, step - 1, step + 1]) {
    const expected = Buffer.from(totpCode(secret, candidate));
    const actual = Buffer.from(code);
    if (
      expected.length === actual.length &&
      timingSafeEqual(expected, actual)
    ) {
      return candidate;
    }
  }
  return null;
}
