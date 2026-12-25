import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../../config/env.js';
import { EmailSender, type OtpEmail } from './email-sender.js';

/** SMTP chạy được với hầu hết dịch vụ: Gmail, Brevo, Amazon SES, Resend... */
export class SmtpEmailSender extends EmailSender {
  private readonly transport: Transporter;

  constructor(private readonly env: Env) {
    super();
    const secure = env.SMTP_PORT === 465;
    this.transport = createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure,
      // Cổng khác 465 bắt buộc nâng lên TLS, không gửi mật khẩu dạng chữ thường.
      requireTLS: !secure,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async sendOtp({ email, code }: OtpEmail): Promise<void> {
    await this.transport.sendMail({
      from: this.env.EMAIL_FROM,
      to: email,
      subject: 'Mã xác thực đăng nhập',
      text: [
        `Mã xác thực của bạn là ${code}.`,
        'Mã có hiệu lực trong 5 phút. Không đưa mã này cho bất kỳ ai.',
        'Nếu bạn không yêu cầu mã, hãy bỏ qua thư này.',
      ].join('\n\n'),
    });
  }
}
