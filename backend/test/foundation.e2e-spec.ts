import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Client } from 'pg';
import { createLogger } from '../src/common/logger.js';
import { createApp } from '../src/create-app.js';
import { runMigrations } from '../src/database/run-migrations.js';
import { testEnv } from './setup.js';

async function start(overrides: Record<string, string> = {}) {
  const app = await createApp(testEnv(overrides));
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

describe('Nền tảng', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await start({
      CORS_ORIGINS: 'http://localhost:5173',
      SWAGGER_ENABLED: 'true',
    });
  });
  afterAll(() => app.close());

  it('GET /health/live và /health/ready trả 200', async () => {
    const live = await app.inject('/health/live');
    const ready = await app.inject('/health/ready');
    expect([live.statusCode, ready.statusCode]).toEqual([200, 200]);
    expect(ready.json()).toEqual({ status: 'ok', database: 'ok' });
    expect(live.headers['x-content-type-options']).toBe('nosniff');
  });

  it('URL không tồn tại trả lỗi theo mẫu chung', async () => {
    const res = await app.inject('/khong-co');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Không tìm thấy',
      requestId: res.headers['x-request-id'],
    });
  });

  it('JSON hỏng trả 400, body quá lớn trả 413', async () => {
    const post = (payload: string) =>
      app.inject({
        method: 'POST',
        url: '/khong-co',
        headers: { 'content-type': 'application/json' },
        payload,
      });
    const broken = await post('{');
    const large = await post(JSON.stringify('a'.repeat(101 * 1024)));
    expect([broken.statusCode, large.statusCode]).toEqual([400, 413]);
    expect(broken.json().code).toBe('BAD_REQUEST');
  });

  it('chỉ cho phép CORS từ web đã khai báo', async () => {
    const from = async (origin: string) =>
      (await app.inject({ url: '/health/live', headers: { origin } })).headers[
        'access-control-allow-origin'
      ];
    expect(await from('http://localhost:5173')).toBe('http://localhost:5173');
    expect(await from('https://ke-xau.example')).toBeUndefined();
  });

  it('Swagger mô tả API khi được bật', async () => {
    const res = await app.inject('/docs-json');
    expect(res.json().paths).toHaveProperty('/health/ready');
  });

  it('Swagger tắt thì không truy cập được', async () => {
    const closed = await start();
    try {
      expect((await closed.inject('/docs-json')).statusCode).toBe(404);
    } finally {
      await closed.close();
    }
  });

  it('mất CSDL: live vẫn 200, ready trả 503 và không lộ chi tiết', async () => {
    const broken = await start({
      DATABASE_URL: 'postgresql://u:bi-mat@127.0.0.1:1/khong_co',
    });
    try {
      expect((await broken.inject('/health/live')).statusCode).toBe(200);
      const ready = await broken.inject('/health/ready');
      expect(ready.statusCode).toBe(503);
      expect(ready.json().code).toBe('DATABASE_UNAVAILABLE');
      expect(ready.body).not.toMatch(/bi-mat|ECONNREFUSED/);
    } finally {
      await broken.close();
    }
  });
});

describe('Log', () => {
  it('che token và bỏ query string', async () => {
    const lines: string[] = [];
    const logger = createLogger(
      { LOG_LEVEL: 'info' },
      { write: (line: string) => void lines.push(line) },
    );
    const app = await createApp(testEnv(), logger);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await app.inject({
      url: '/health/live?phone=0900000000',
      headers: { authorization: 'Bearer bi-mat' },
    });
    logger.info({ body: { otp: '123456' } });
    await app.close();

    const output = lines.join('');
    expect(output).toContain('/health/live');
    expect(output).not.toMatch(/0900000000|bi-mat|123456/);
  });
});

describe('Migration', () => {
  it('chạy đồng thời và chạy lại đều an toàn', async () => {
    const url = testEnv().DATABASE_URL;
    await Promise.all([runMigrations(url), runMigrations(url)]);
    await runMigrations(url);

    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      const { rows } = await client.query(
        "SELECT to_regprocedure('set_updated_at()') IS NOT NULL AS ok",
      );
      expect(rows).toEqual([{ ok: true }]);
    } finally {
      await client.end();
    }
  });
});
