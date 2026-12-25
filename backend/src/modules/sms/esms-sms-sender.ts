import type { Env } from '../../config/env.js';
import { SmsSender, type OtpMessage } from './sms-sender.js';

const ENDPOINT =
  'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/';

/** https://developers.esms.vn/en/esms-api/send-sms-api/send-otp-customer-care-message */
export class EsmsSmsSender extends SmsSender {
  constructor(
    private readonly env: Env,
    private readonly endpoint = ENDPOINT,
  ) {
    super();
  }

  async sendOtp({ phone, code, requestId }: OtpMessage): Promise<void> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        ApiKey: this.env.ESMS_API_KEY,
        SecretKey: this.env.ESMS_SECRET_KEY,
        Brandname: this.env.ESMS_BRANDNAME,
        SmsType: '2',
        Phone: phone.replace(/^\+84/, '0'),
        Content: this.env.SMS_OTP_TEMPLATE.replace('{code}', code),
        IsUnicode: '0',
        Sandbox: this.env.ESMS_SANDBOX ? '1' : '0',
        RequestId: requestId,
      }),
    });
    if (!response.ok) throw new Error(`eSMS trả HTTP ${response.status}`);

    const result = (await response.json()) as {
      CodeResult?: string;
      ErrorMessage?: string;
    };
    // 100 nghĩa là eSMS đã nhận yêu cầu, chưa chắc tin đã tới máy khách.
    if (String(result.CodeResult) !== '100') {
      throw new Error(
        `eSMS từ chối: ${result.CodeResult} ${result.ErrorMessage ?? ''}`,
      );
    }
  }
}
