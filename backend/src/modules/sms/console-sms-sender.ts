import { Injectable, Logger } from '@nestjs/common';
import { SmsSender, type OtpMessage } from './sms-sender.js';

/** Bản giả lập. Cấu hình không cho phép dùng trong production. */
@Injectable()
export class ConsoleSmsSender extends SmsSender {
  private readonly logger = new Logger('SMS GIẢ LẬP');

  async sendOtp({ phone, code }: OtpMessage): Promise<void> {
    this.logger.log(`OTP của ${phone} là ${code}`);
  }
}
