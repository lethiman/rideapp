import { existsSync } from 'node:fs';
import { z } from 'zod';

const booleanText = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Khóa bí mật 32 byte, viết dạng base64url. */
const secretKey = z
  .string({ error: 'thiếu, hãy chạy: npm run secrets:generate' })
  .regex(
    /^[A-Za-z0-9_-]{43}$/,
    'phải là 32 byte base64url, hãy chạy: npm run secrets:generate',
  )
  .transform((v) => Buffer.from(v, 'base64url'));

const optionalText = z
  .string()
  .optional()
  .transform((v) => v || undefined);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url({ protocol: /^https?$/ }))),
    // Địa chỉ proxy được tin, ví dụ "loopback" hoặc "10.0.0.0/8". Không nhận
    // "true" vì khi đó ai cũng giả được IP để né giới hạn tần suất.
    TRUST_PROXY: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((address) => address.trim())
          .filter(Boolean),
      )
      .refine((list) => !list.includes('true'), 'phải là địa chỉ proxy'),
    SWAGGER_ENABLED: booleanText.default(false),

    JWT_SECRET: secretKey,
    OTP_SECRET: secretKey,
    TOTP_ENCRYPTION_KEY: secretKey,

    SMS_PROVIDER: z.enum(['console', 'esms']).default('console'),
    SMS_OTP_TEMPLATE: z
      .string()
      .includes('{code}')
      .default('Ma xac thuc cua ban la {code}. Ma co hieu luc trong 5 phut.'),
    ESMS_API_KEY: optionalText,
    ESMS_SECRET_KEY: optionalText,
    ESMS_BRANDNAME: optionalText,
    ESMS_SANDBOX: booleanText.default(false),

    EMAIL_PROVIDER: z.enum(['console', 'smtp', 'off']).default('console'),
    SMTP_HOST: optionalText,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
    SMTP_USER: optionalText,
    SMTP_PASSWORD: optionalText,
    EMAIL_FROM: optionalText,
  })
  .refine((env) => !(env.NODE_ENV === 'production' && env.SWAGGER_ENABLED), {
    path: ['SWAGGER_ENABLED'],
    message: 'không được bật trong production',
  })
  .refine(
    (env) => !(env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console'),
    {
      path: ['SMS_PROVIDER'],
      message: 'production phải dùng nhà cung cấp SMS thật',
    },
  )
  .refine((env) => !(env.NODE_ENV === 'production' && env.ESMS_SANDBOX), {
    path: ['ESMS_SANDBOX'],
    message:
      'phải là false trong production, nếu không khách không nhận được tin',
  })
  .refine(
    (env) =>
      env.SMS_PROVIDER !== 'esms' ||
      (env.ESMS_API_KEY && env.ESMS_SECRET_KEY && env.ESMS_BRANDNAME),
    {
      path: ['SMS_PROVIDER'],
      message: 'esms cần ESMS_API_KEY, ESMS_SECRET_KEY và ESMS_BRANDNAME',
    },
  )
  .refine(
    (env) =>
      !(env.NODE_ENV === 'production' && env.EMAIL_PROVIDER === 'console'),
    {
      path: ['EMAIL_PROVIDER'],
      message: 'production phải là smtp hoặc off',
    },
  )
  .refine(
    (env) =>
      env.EMAIL_PROVIDER !== 'smtp' ||
      (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD && env.EMAIL_FROM),
    {
      path: ['EMAIL_PROVIDER'],
      message: 'smtp cần SMTP_HOST, SMTP_USER, SMTP_PASSWORD và EMAIL_FROM',
    },
  );

export type Env = z.infer<typeof envSchema>;

/** Token để inject cấu hình đã kiểm tra: `@Inject(ENV) env: Env`. */
export const ENV = Symbol('ENV');

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Chỉ in tên biến và lý do, không in giá trị vì có thể là mật khẩu.
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Cấu hình môi trường không hợp lệ:\n${details}`);
  }
  return result.data;
}

/** Biến đã có trong hệ điều hành được ưu tiên hơn file .env. */
export function loadEnv(): Env {
  if (existsSync('.env')) process.loadEnvFile('.env');
  return parseEnv(process.env);
}
