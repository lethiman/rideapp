export interface OtpEmail {
  email: string;
  code: string;
}

/** Thêm nhà cung cấp mới: viết một class con rồi khai báo trong EmailModule. */
export abstract class EmailSender {
  /** false khi EMAIL_PROVIDER=off. */
  readonly enabled: boolean = true;
  /** Ném lỗi nếu máy chủ mail không nhận thư. */
  abstract sendOtp(message: OtpEmail): Promise<void>;
}
