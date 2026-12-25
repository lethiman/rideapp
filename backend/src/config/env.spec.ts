import { parseEnv } from './env.js';

const key = 'A'.repeat(43);
const valid = {
  JWT_SECRET: key,
  OTP_SECRET: key,
  TOTP_ENCRYPTION_KEY: key,
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:bi-mat@127.0.0.1:5432/ride_app',
};

describe('parseEnv', () => {
  it('điền giá trị mặc định', () => {
    expect(parseEnv(valid)).toMatchObject({
      PORT: 3000,
      HOST: '127.0.0.1',
      CORS_ORIGINS: [],
      TRUST_PROXY: [],
      SWAGGER_ENABLED: false,
    });
  });

  it('tách danh sách CORS', () => {
    const env = parseEnv({
      ...valid,
      CORS_ORIGINS: 'http://localhost:5173, https://admin.example.com',
    });
    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:5173',
      'https://admin.example.com',
    ]);
  });

  it('báo tên biến sai nhưng không lộ giá trị', () => {
    const run = () =>
      parseEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'mysql://u:bi-mat@h/d',
      });
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).not.toThrow(/bi-mat/);
  });

  it('không cho bật Swagger trong production', () => {
    expect(() =>
      parseEnv({ ...valid, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }),
    ).toThrow(/SWAGGER_ENABLED/);
  });

  it('production không chạy với SMS giả lập', () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      /SMS_PROVIDER/,
    );
  });

  it('smtp báo thiếu khóa, production không dùng email giả lập', () => {
    expect(() => parseEnv({ ...valid, EMAIL_PROVIDER: 'smtp' })).toThrow(
      /EMAIL_PROVIDER.*SMTP_HOST/,
    );
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(
      /EMAIL_PROVIDER/,
    );
  });

  it('không cho tin mọi proxy', () => {
    expect(() => parseEnv({ ...valid, TRUST_PROXY: 'true' })).toThrow(
      /TRUST_PROXY/,
    );
  });

  it('báo cách tạo khóa khi thiếu', () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: undefined })).toThrow(
      /JWT_SECRET.*secrets:generate/,
    );
  });
});
