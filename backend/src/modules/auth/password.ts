import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);
const PARAMS = { memory: 65_536, passes: 3, parallelism: 1 };

async function derive(
  password: string,
  nonce: Buffer,
  params: typeof PARAMS,
): Promise<Buffer> {
  return argon2Async('argon2id', {
    message: password.normalize('NFKC'),
    nonce,
    tagLength: 32,
    ...params,
  });
}

/** Lưu kèm tham số để sau này tăng độ khó mà mật khẩu cũ vẫn dùng được. */
export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const hash = await derive(password, nonce, PARAMS);
  const { memory, passes, parallelism } = PARAMS;
  return [
    'argon2id',
    `${memory},${passes},${parallelism}`,
    nonce.toString('base64url'),
    hash.toString('base64url'),
  ].join('$');
}

const dummyHash = hashPassword(randomBytes(16).toString('hex'));

/**
 * Tài khoản không tồn tại vẫn tính băm với một mã giả, để thời gian phản hồi
 * không cho biết email nào có thật.
 */
export async function verifyPassword(
  password: string,
  stored: string | null | undefined,
): Promise<boolean> {
  const [, params, nonce, hash] = (stored ?? (await dummyHash)).split('$');
  const [memory, passes, parallelism] = params.split(',').map(Number);
  const actual = await derive(password, Buffer.from(nonce, 'base64url'), {
    memory,
    passes,
    parallelism,
  });
  const matches = timingSafeEqual(actual, Buffer.from(hash, 'base64url'));
  return matches && Boolean(stored);
}
