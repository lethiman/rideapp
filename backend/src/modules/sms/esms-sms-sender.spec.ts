import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Env } from '../../config/env.js';
import { EsmsSmsSender } from './esms-sms-sender.js';

const env = {
  ESMS_API_KEY: 'api',
  ESMS_SECRET_KEY: 'secret',
  ESMS_BRANDNAME: 'BRAND',
  ESMS_SANDBOX: true,
  SMS_OTP_TEMPLATE: 'Ma la {code}.',
} as Env;

describe('EsmsSmsSender', () => {
  let server: Server;
  let sender: EsmsSmsSender;
  let received: Record<string, string>;
  let respond: { status: number; body: unknown };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        received = JSON.parse(body);
        res.writeHead(respond.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(respond.body));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    sender = new EsmsSmsSender(env, `http://127.0.0.1:${port}`);
  });
  afterAll(() => server.close());

  const send = () =>
    sender.sendOtp({ phone: '+84901234567', code: '012345', requestId: 'r1' });

  it('gửi đúng dữ liệu theo tài liệu eSMS', async () => {
    respond = { status: 200, body: { CodeResult: '100', SMSID: 'x' } };
    await send();
    expect(received).toEqual({
      ApiKey: 'api',
      SecretKey: 'secret',
      Brandname: 'BRAND',
      SmsType: '2',
      Phone: '0901234567',
      Content: 'Ma la 012345.',
      IsUnicode: '0',
      Sandbox: '1',
      RequestId: 'r1',
    });
  });

  it('báo lỗi khi eSMS từ chối hoặc hỏng', async () => {
    respond = {
      status: 200,
      body: { CodeResult: '101', ErrorMessage: 'Authorize Failed' },
    };
    await expect(send()).rejects.toThrow(/101 Authorize Failed/);
    respond = { status: 500, body: {} };
    await expect(send()).rejects.toThrow(/HTTP 500/);
  });
});
