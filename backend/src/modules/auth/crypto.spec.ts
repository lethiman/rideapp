import { randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './password.js';
import { decrypt, encrypt } from './secret-box.js';
import { base32, matchTotp, totpCode } from './totp.js';

describe('TOTP', () => {
  const secret = Buffer.from('12345678901234567890');

  // Dữ liệu mẫu trong phụ lục B của RFC 6238, lấy 6 số cuối.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [20000000000, '353130'],
  ])('khớp RFC 6238 tại giây %i', (seconds, expected) => {
    expect(totpCode(secret, Math.floor(seconds / 30))).toBe(expected);
  });

  it('chỉ chấp nhận lệch một bước', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(matchTotp(secret, totpCode(secret, step - 1), now)).toBe(step - 1);
    expect(matchTotp(secret, totpCode(secret, step - 2), now)).toBeNull();
  });

  it('mã hóa base32 đúng chuẩn', () => {
    expect(base32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
  });
});

describe('Mật khẩu', () => {
  it('đúng thì qua, sai hoặc không có tài khoản thì không', async () => {
    const stored = await hashPassword('mat-khau-rat-dai');
    expect(stored).not.toContain('mat-khau');
    expect(await verifyPassword('mat-khau-rat-dai', stored)).toBe(true);
    expect(await verifyPassword('mat-khau-khac', stored)).toBe(false);
    expect(await verifyPassword('mat-khau-rat-dai', null)).toBe(false);
  });
});

describe('Mã hóa', () => {
  it('giải mã được, nhưng không dùng được cho người khác', () => {
    const key = randomBytes(32);
    const box = encrypt(key, Buffer.from('bi-mat'), 'user-1');
    expect(decrypt(key, box, 'user-1').toString()).toBe('bi-mat');
    expect(() => decrypt(key, box, 'user-2')).toThrow();
  });
});
