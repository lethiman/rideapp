import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Env } from '../../config/env.js';
import { SmtpEmailSender } from './smtp-email-sender.js';

describe('SmtpEmailSender', () => {
  let server: Server;
  let commands: string[];

  beforeAll(async () => {
    // Máy chủ SMTP tối giản, cố ý không hỗ trợ TLS.
    server = createServer((socket: Socket) => {
      socket.write('220 test\r\n');
      socket.on('data', (data) => {
        const line = data.toString();
        commands.push(line);
        if (/^EHLO/i.test(line)) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('502 khong ho tro\r\n');
      });
      socket.on('error', () => {});
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  afterAll(() => server.close());

  it('không gửi mật khẩu khi máy chủ mail không có TLS', async () => {
    commands = [];
    const sender = new SmtpEmailSender({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: (server.address() as AddressInfo).port,
      SMTP_USER: 'user',
      SMTP_PASSWORD: 'bi-mat',
      EMAIL_FROM: 'test@example.com',
    } as Env);
    await expect(
      sender.sendOtp({ email: 'a@example.com', code: '123456' }),
    ).rejects.toThrow();
    expect(commands.some((c) => /^EHLO/i.test(c))).toBe(true);
    expect(commands.some((c) => /^(AUTH|MAIL|DATA)/i.test(c))).toBe(false);
  });
});
