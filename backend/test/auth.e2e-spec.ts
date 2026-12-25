import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { saveAdmin } from '../src/cli/save-admin.js';
import { createLogger } from '../src/common/logger.js';
import { createApp } from '../src/create-app.js';
import { PG_POOL } from '../src/database/database.module.js';
import { runMigrations } from '../src/database/run-migrations.js';
import * as schema from '../src/database/schema/index.js';
import { currentStep, totpCode } from '../src/modules/auth/totp.js';
import { EmailSender } from '../src/modules/email/email-sender.js';
import { SmsSender } from '../src/modules/sms/sms-sender.js';
import { testEnv } from './setup.js';

const ORIGIN = 'http://localhost:5173';
const PASSWORD = 'mat-khau-quan-tri-1';

const env = testEnv({ LOG_LEVEL: 'info', CORS_ORIGINS: ORIGIN });
const logs: string[] = [];
let app: NestFastifyApplication;
let pool: Pool;
let ipCounter = 0;

interface CallOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: object;
  token?: string;
  cookies?: Record<string, string>;
  origin?: string;
  ip?: string;
}

/** Mỗi lần gọi dùng một IP riêng, trừ test cần chung IP. */
function call(url: string, options: CallOptions = {}) {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.origin) headers.origin = options.origin;
  ipCounter += 1;
  return app.inject({
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    url,
    headers,
    payload: options.body,
    cookies: options.cookies,
    remoteAddress:
      options.ip ??
      `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`,
  });
}

function lastCode(): string {
  const match = logs
    .join('')
    .match(/OTP của \S+ là (\d{6})/g)
    ?.at(-1);
  if (!match) throw new Error('Không thấy OTP trong log');
  return match.slice(-6);
}

async function requestOtp(phone: string) {
  const res = await call('/v1/auth/otp/request', { body: { phone } });
  expect(res.statusCode).toBe(200);
  return { challengeId: res.json().challengeId as string, code: lastCode() };
}

async function login(phone: string) {
  const otp = await requestOtp(phone);
  const res = await call('/v1/auth/otp/verify', { body: otp });
  expect(res.statusCode).toBe(200);
  // Lùi thời gian để cùng số này xin mã tiếp được ngay trong test.
  await pool.query(
    "UPDATE otp_challenges SET created_at = created_at - interval '61 seconds'",
  );
  return res.json() as {
    accessToken: string;
    refreshToken: string;
    isNewUser: boolean;
  };
}

const refresh = (refreshToken: string) =>
  call('/v1/auth/refresh', { body: { refreshToken } });

const wrongCode = (code: string) => (code === '000000' ? '000001' : '000000');

beforeAll(async () => {
  await runMigrations(env.DATABASE_URL);
  app = await createApp(
    env,
    createLogger(env, { write: (line: string) => void logs.push(line) }),
  );
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  pool = app.get<Pool>(PG_POOL);
  await pool.query(
    'TRUNCATE users, sessions, refresh_tokens, otp_challenges, audit_logs CASCADE',
  );
});
afterAll(() => app.close());

describe('OTP', () => {
  it('tạo khách mới, lần sau đăng nhập vào đúng tài khoản cũ', async () => {
    const first = await login('0901000001');
    const second = await login('+84901000001');
    expect([first.isNewUser, second.isNewUser]).toEqual([true, false]);

    const [a, b] = await Promise.all(
      [first, second].map((s) => call('/v1/me', { token: s.accessToken })),
    );
    expect(a.json()).toMatchObject({
      phone: '+84901000001',
      roles: ['customer'],
      status: 'active',
    });
    expect(b.json().id).toBe(a.json().id);
    expect(a.body).not.toMatch(/password/i);
  });

  it('một mã chỉ dùng được một lần, kể cả gửi song song', async () => {
    const otp = await requestOtp('0901000002');
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call('/v1/auth/otp/verify', { body: otp }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      200, 401, 401, 401, 401,
    ]);
  });

  it('thử sai 5 lần song song thì mã đúng cũng không còn dùng được', async () => {
    const { challengeId, code } = await requestOtp('0901000003');
    await Promise.all(
      Array.from({ length: 5 }, () =>
        call('/v1/auth/otp/verify', {
          body: { challengeId, code: wrongCode(code) },
        }),
      ),
    );
    const res = await call('/v1/auth/otp/verify', {
      body: { challengeId, code },
    });
    expect([res.statusCode, res.json().code]).toEqual([401, 'INVALID_OTP']);
  });

  it('mã hết hạn bị từ chối', async () => {
    const otp = await requestOtp('0901000004');
    await pool.query(
      'UPDATE otp_challenges SET expires_at = now() WHERE id=$1',
      [otp.challengeId],
    );
    const res = await call('/v1/auth/otp/verify', { body: otp });
    expect(res.statusCode).toBe(401);
  });

  it('gửi dồn dập chỉ được một tin, và tối đa 5 tin mỗi giờ', async () => {
    const body = { phone: '0901000005' };
    const burst = await Promise.all(
      Array.from({ length: 5 }, () => call('/v1/auth/otp/request', { body })),
    );
    expect(burst.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(burst.find((r) => r.statusCode === 429)?.json()).toMatchObject({
      code: 'OTP_RESEND_TOO_SOON',
      details: { retryAfterSeconds: expect.any(Number) },
    });

    await pool.query(
      `INSERT INTO otp_challenges (phone, code_hash, expires_at, created_at)
       SELECT '+84901000006', 'x', now(), now() - interval '5 minutes'
       FROM generate_series(1, 5)`,
    );
    const res = await call('/v1/auth/otp/request', {
      body: { phone: '0901000006' },
    });
    expect(res.json().code).toBe('OTP_LIMIT_REACHED');
  });

  it('nhà cung cấp SMS lỗi thì trả 503', async () => {
    const spy = vi
      .spyOn(app.get(SmsSender), 'sendOtp')
      .mockRejectedValueOnce(new Error('hỏng'));
    const res = await call('/v1/auth/otp/request', {
      body: { phone: '0901000007' },
    });
    spy.mockRestore();
    expect([res.statusCode, res.json().code]).toEqual([503, 'SMS_UNAVAILABLE']);
  });

  it('số sai trả 400 kèm chi tiết', async () => {
    const res = await call('/v1/auth/otp/request', { body: { phone: '123' } });
    expect(res.json()).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      details: [expect.stringContaining('không hợp lệ')],
    });
  });
});

describe('OTP qua email', () => {
  const request = (email: string) =>
    call('/v1/auth/otp/email/request', { body: { email } });
  const verify = (challengeId: string, code: string) =>
    call('/v1/auth/otp/verify', { body: { challengeId, code } });

  it('tạo khách mới, viết hoa hay thường vẫn là một tài khoản', async () => {
    const first = await request(' Khach@Example.com ');
    const one = await verify(first.json().challengeId, lastCode());
    await pool.query(
      "UPDATE otp_challenges SET created_at = created_at - interval '61 seconds'",
    );
    const second = await request('khach@example.com');
    const two = await verify(second.json().challengeId, lastCode());
    expect([one.json().isNewUser, two.json().isNewUser]).toEqual([true, false]);
    const me = await call('/v1/me', { token: two.json().accessToken });
    expect(me.json()).toMatchObject({
      email: 'khach@example.com',
      phone: null,
      roles: ['customer'],
    });
  });

  it('gửi dồn dập chỉ được một thư', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => request('don-dap@example.com')),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
  });

  it('email sai trả 400, máy chủ mail lỗi trả 503', async () => {
    expect((await request('khong-phai-email')).statusCode).toBe(400);
    const spy = vi
      .spyOn(app.get(EmailSender), 'sendOtp')
      .mockRejectedValueOnce(new Error('hỏng'));
    const res = await request('loi@example.com');
    spy.mockRestore();
    expect([res.statusCode, res.json().code]).toEqual([
      503,
      'EMAIL_UNAVAILABLE',
    ]);
  });

  it('không dùng được để vào tài khoản quản trị', async () => {
    const db = drizzle(pool, { schema });
    const spy = vi.spyOn(app.get(EmailSender), 'sendOtp');
    const input = {
      password: PASSWORD,
      role: 'support',
      reset: false,
    } as const;

    // Đã là nhân viên: trả lời như thường nhưng không gửi mã.
    await saveAdmin(db, env.TOTP_ENCRYPTION_KEY, {
      ...input,
      email: 'nhan-vien@example.com',
    });
    expect((await request('nhan-vien@example.com')).statusCode).toBe(200);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();

    // Trở thành nhân viên sau khi mã đã gửi: mã đúng cũng bị từ chối.
    const pending = await request('sap-lam@example.com');
    const code = lastCode();
    await saveAdmin(db, env.TOTP_ENCRYPTION_KEY, {
      ...input,
      email: 'sap-lam@example.com',
    });
    const res = await verify(pending.json().challengeId, code);
    expect([res.statusCode, res.json().code]).toEqual([401, 'INVALID_OTP']);

    await expect(
      saveAdmin(db, env.TOTP_ENCRYPTION_KEY, {
        ...input,
        email: 'khach@example.com',
        reset: true,
      }),
    ).rejects.toThrow(/khách hàng/);
  });
});

describe('Phiên đăng nhập', () => {
  it('làm mới token, dùng lại token cũ sau 10 giây thì hủy cả phiên', async () => {
    const first = await login('0902000001');
    const res = await refresh(first.refreshToken);
    expect(res.statusCode).toBe(200);
    const next = res.json();
    expect(next.refreshToken).not.toBe(first.refreshToken);

    await pool.query(
      "UPDATE refresh_tokens SET used_at = used_at - interval '11 seconds' WHERE used_at IS NOT NULL",
    );
    expect((await refresh(first.refreshToken)).statusCode).toBe(401);
    expect((await refresh(next.refreshToken)).statusCode).toBe(401);
    expect((await call('/v1/me', { token: next.accessToken })).statusCode).toBe(
      401,
    );
    const audit = await pool.query(
      "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'session.token_reuse'",
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('hai yêu cầu làm mới cùng lúc không làm người dùng bị đăng xuất', async () => {
    const { refreshToken } = await login('0902000002');
    const results = await Promise.all([
      refresh(refreshToken),
      refresh(refreshToken),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
    const me = await call('/v1/me', { token: results[0].json().accessToken });
    expect(me.statusCode).toBe(200);
  });

  it('phiên quá hạn thì cả hai loại token đều hỏng', async () => {
    const s = await login('0902000003');
    await pool.query('UPDATE sessions SET expires_at = now()');
    expect((await call('/v1/me', { token: s.accessToken })).statusCode).toBe(
      401,
    );
    expect((await refresh(s.refreshToken)).statusCode).toBe(401);
  });

  it('CSDL không lưu token gốc', async () => {
    const s = await login('0902000004');
    const { rows } = await pool.query('SELECT token_hash FROM refresh_tokens');
    expect(rows.map((r) => r.token_hash)).not.toContain(s.refreshToken);
  });

  it('đăng xuất một thiết bị, thiết bị kia vẫn dùng được', async () => {
    const phone = await login('0902000005');
    const tablet = await login('0902000005');
    const list = await call('/v1/auth/sessions', { token: phone.accessToken });
    expect(list.json()).toHaveLength(2);
    const other = list.json().find((s: { current: boolean }) => !s.current);

    const stranger = await login('0902000006');
    const url = `/v1/auth/sessions/${other.id}`;
    expect(
      (await call(url, { method: 'DELETE', token: stranger.accessToken }))
        .statusCode,
    ).toBe(404);
    expect(
      (await call(url, { method: 'DELETE', token: phone.accessToken }))
        .statusCode,
    ).toBe(204);

    expect(
      (await call('/v1/me', { token: tablet.accessToken })).statusCode,
    ).toBe(401);
    expect(
      (await call('/v1/me', { token: phone.accessToken })).statusCode,
    ).toBe(200);
  });

  it('đăng xuất có hiệu lực ngay, đăng xuất tất cả hủy mọi phiên', async () => {
    const a = await login('0902000007');
    await call('/v1/auth/logout', { method: 'POST', token: a.accessToken });
    expect((await call('/v1/me', { token: a.accessToken })).statusCode).toBe(
      401,
    );

    const b = await login('0902000007');
    const c = await login('0902000007');
    await call('/v1/auth/logout-all', { method: 'POST', token: b.accessToken });
    expect((await call('/v1/me', { token: c.accessToken })).statusCode).toBe(
      401,
    );
  });

  it.each([
    ['không có', undefined],
    ['rác', 'abc'],
    [
      'JWT alg none',
      `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"x","sid":"x"}').toString('base64url')}.`,
    ],
  ])('token %s trả 401', async (_name, token) => {
    expect((await call('/v1/me', { token })).statusCode).toBe(401);
  });
});

describe('Quản trị', () => {
  let secret: Buffer;
  const db = () => drizzle(pool, { schema });

  /** Mỗi lần gọi cần một mã chưa dùng; tua lại mốc trong CSDL thay vì chờ 30 giây. */
  async function adminLogin(
    override: {
      email?: string;
      password?: string;
      code?: string;
      origin?: string | null;
      ip?: string;
    } = {},
  ) {
    const step = currentStep();
    return call('/v1/auth/admin/login', {
      body: {
        email: override.email ?? 'Admin@Example.com',
        password: override.password ?? PASSWORD,
        code: override.code ?? totpCode(secret, step),
      },
      origin:
        override.origin === null ? undefined : (override.origin ?? ORIGIN),
      ip: override.ip,
    });
  }
  const allowReuse = () =>
    pool.query('UPDATE user_totp SET last_used_step = NULL');

  async function adminCookies() {
    await allowReuse();
    const res = await adminLogin();
    expect(res.statusCode).toBe(200);
    return Object.fromEntries(res.cookies.map((c) => [c.name, c.value]));
  }

  beforeAll(async () => {
    secret = await saveAdmin(db(), env.TOTP_ENCRYPTION_KEY, {
      email: 'admin@example.com',
      password: PASSWORD,
      role: 'admin',
      reset: false,
    });
  });

  it('đăng nhập đặt cookie an toàn, không trả token trong body', async () => {
    const res = await adminLogin();
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json())).toEqual(['sessionExpiresAt']);
    expect(res.cookies).toHaveLength(2);
    for (const cookie of res.cookies) {
      expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
    }
  });

  it('một mã 2 lớp không dùng lại được', async () => {
    await allowReuse();
    const code = totpCode(secret, currentStep());
    const results = await Promise.all([
      adminLogin({ code }),
      adminLogin({ code }),
    ]);
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      200, 401,
    ]);
  });

  it('sai email, mật khẩu hay mã đều nhận cùng một lỗi', async () => {
    await allowReuse();
    const code = totpCode(secret, currentStep());
    const results = [
      await adminLogin({ email: 'khong-co@example.com' }),
      await adminLogin({ password: 'sai' }),
      await adminLogin({ code: wrongCode(code) }),
    ];
    for (const res of results) {
      expect([res.statusCode, res.json().code]).toEqual([
        401,
        'INVALID_CREDENTIALS',
      ]);
    }
  });

  it('sai 5 lần từ một IP thì bị chặn, IP khác vẫn vào được', async () => {
    const ip = '10.9.9.9';
    for (let i = 0; i < 5; i += 1) await adminLogin({ password: 'sai', ip });
    await allowReuse();
    expect((await adminLogin({ ip })).json().code).toBe('LOGIN_LOCKED');
    expect((await adminLogin()).statusCode).toBe(200);
  });

  it('cookie dùng được cho GET; POST từ trang lạ bị chặn', async () => {
    const cookies = await adminCookies();
    expect((await call('/v1/me', { cookies })).statusCode).toBe(200);

    for (const origin of ['https://ke-xau.example', undefined]) {
      for (const url of ['/v1/auth/logout', '/v1/auth/refresh']) {
        const res = await call(url, { method: 'POST', cookies, origin });
        expect([res.statusCode, res.json().code]).toEqual([
          403,
          'UNTRUSTED_ORIGIN',
        ]);
      }
    }
    expect((await adminLogin({ origin: null })).statusCode).toBe(403);

    const refreshed = await call('/v1/auth/refresh', {
      method: 'POST',
      cookies,
      origin: ORIGIN,
    });
    expect([refreshed.statusCode, refreshed.cookies.length]).toEqual([200, 2]);
    // Token của web không đổi được qua body để lấy token ra ngoài cookie.
    expect((await refresh(refreshed.cookies[1].value)).statusCode).toBe(401);
  });

  it('phân quyền: khách 403, hỗ trợ chỉ xem, quản trị khóa được', async () => {
    const customer = await login('0903000001');
    const customerId = (
      await call('/v1/me', { token: customer.accessToken })
    ).json().id;
    const block = `/v1/admin/users/${customerId}/block`;
    const body = { reason: 'Gian lận' };

    expect(
      (await call('/v1/admin/users', { token: customer.accessToken }))
        .statusCode,
    ).toBe(403);
    expect((await call('/v1/admin/users')).statusCode).toBe(401);

    const cookies = await adminCookies();
    const setRole = (role: string) =>
      pool.query(
        "UPDATE user_roles SET role = $1 WHERE user_id = (SELECT id FROM users WHERE email = 'admin@example.com')",
        [role],
      );
    // Đổi vai trò có hiệu lực ngay, không cần đăng nhập lại.
    await setRole('support');
    expect((await call('/v1/admin/users', { cookies })).statusCode).toBe(200);
    expect(
      (await call(block, { body, cookies, origin: ORIGIN })).statusCode,
    ).toBe(403);
    await setRole('admin');

    const blocked = await call(block, { body, cookies, origin: ORIGIN });
    expect(blocked.json()).toMatchObject({ id: customerId, status: 'blocked' });
    expect(
      (await call('/v1/me', { token: customer.accessToken })).statusCode,
    ).toBe(401);
    const again = await call('/v1/auth/otp/verify', {
      body: await requestOtp('0903000001'),
    });
    expect([again.statusCode, again.json().code]).toEqual([
      403,
      'ACCOUNT_BLOCKED',
    ]);

    const unblock = await call(`/v1/admin/users/${customerId}/unblock`, {
      method: 'POST',
      cookies,
      origin: ORIGIN,
    });
    expect(unblock.json().status).toBe('active');
    const audit = await pool.query(
      "SELECT action FROM audit_logs WHERE target = $1 AND action LIKE 'user.%' ORDER BY id",
      [customerId],
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      'user.block',
      'user.unblock',
    ]);
  });

  it('không tự khóa mình; danh sách phân trang không trùng', async () => {
    const cookies = await adminCookies();
    const me = (await call('/v1/me', { cookies })).json();
    const self = await call(`/v1/admin/users/${me.id}/block`, {
      body: { reason: 'thử' },
      cookies,
      origin: ORIGIN,
    });
    expect(self.statusCode).toBe(409);

    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `&cursor=${cursor}` : '';
      const page = (
        await call(`/v1/admin/users?limit=3${query}`, { cookies })
      ).json();
      ids.push(...page.items.map((u: { id: string }) => u.id));
      cursor = page.nextCursor;
    } while (cursor);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM users');
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(rows[0].n);
  });

  it('đặt lại tài khoản hủy phiên cũ và đổi mã 2 lớp', async () => {
    const cookies = await adminCookies();
    const input = {
      email: 'admin@example.com',
      password: PASSWORD,
      role: 'admin',
    } as const;
    await expect(
      saveAdmin(db(), env.TOTP_ENCRYPTION_KEY, { ...input, reset: false }),
    ).rejects.toThrow(/đã tồn tại/);
    secret = await saveAdmin(db(), env.TOTP_ENCRYPTION_KEY, {
      ...input,
      reset: true,
    });
    expect((await call('/v1/me', { cookies })).statusCode).toBe(401);
    expect((await adminLogin()).statusCode).toBe(200);
  });
});

describe('Giới hạn tần suất', () => {
  it('quá 20 lần xin OTP mỗi phút từ một IP thì trả 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      const res = await call('/v1/auth/otp/request', {
        body: { phone: '123' },
        ip: '10.8.8.8',
      });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(400));
    expect(statuses[20]).toBe(429);
  });
});

it('log không chứa token hay mật khẩu', () => {
  const output = logs.join('');
  expect(output).not.toContain(PASSWORD);
  expect(output).not.toMatch(/Bearer |eyJhbGci/);
});
