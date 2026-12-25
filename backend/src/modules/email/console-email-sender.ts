import { Logger } from '@nestjs/common';
import { EmailSender, type OtpEmail } from './email-sender.js';

/** Bản giả lập. Cấu hình không cho phép dùng trong production. */
export class ConsoleEmailSender extends EmailSender {
  private readonly logger = new Logger('EMAIL GIẢ LẬP');

  async sendOtp({ email, code }: OtpEmail): Promise<void> {
    this.logger.log(`OTP của ${email} là ${code}`);
  }
}
