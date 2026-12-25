import { z } from 'zod';

/** Nhận 0901234567 hoặc +84901234567, luôn trả về dạng +84. */
export const phoneSchema = z
  .string()
  .max(20)
  .transform((v) => v.replace(/[\s.-]/g, '').replace(/^0/, '+84'))
  .pipe(
    z.string().regex(/^\+84[35789]\d{8}$/, 'Số di động Việt Nam không hợp lệ'),
  )
  .meta({ example: '0901234567' });

const sixDigits = z
  .string()
  .regex(/^\d{6}$/, 'Mã gồm 6 chữ số')
  .meta({ example: '123456' });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Email không hợp lệ'))
  .meta({ example: 'khach@example.com' });

export const requestOtpSchema = z.object({ phone: phoneSchema });
export const requestEmailOtpSchema = z.object({ email: emailSchema });

export const verifyOtpSchema = z.object({
  challengeId: z.uuid(),
  code: sixDigits,
  deviceName: z.string().trim().min(1).max(100).optional(),
});

export const adminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
  code: sixDigits,
});

/** App gửi token trong body; web quản trị để trống vì token nằm trong cookie. */
export const refreshSchema = z
  .object({ refreshToken: z.string().min(1).max(200).optional() })
  .optional();

export const idSchema = z.uuid();
