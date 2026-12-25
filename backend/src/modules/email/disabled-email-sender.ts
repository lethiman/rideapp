import { EmailSender } from './email-sender.js';

export class DisabledEmailSender extends EmailSender {
  override readonly enabled = false;

  async sendOtp(): Promise<void> {
    throw new Error('OTP qua email đang tắt');
  }
}
