export interface OtpMessage {
  /** Dạng +84901234567. */
  phone: string;
  code: string;
  /** Mã duy nhất để nhà cung cấp chặn gửi trùng. */
  requestId: string;
}

/** Thêm nhà cung cấp mới: viết một class con rồi khai báo trong SmsModule. */
export abstract class SmsSender {
  /** Ném lỗi nếu nhà cung cấp không nhận tin. */
  abstract sendOtp(message: OtpMessage): Promise<void>;
}
