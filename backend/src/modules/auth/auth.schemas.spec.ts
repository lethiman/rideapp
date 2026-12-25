import { phoneSchema } from './auth.schemas.js';

describe('phoneSchema', () => {
  it.each(['0901234567', '+84901234567', '090 123 4567', '090.123.4567'])(
    'chuẩn hóa %s',
    (input) => expect(phoneSchema.parse(input)).toBe('+84901234567'),
  );

  it.each(['', '123', '0201234567', '+12025550123', '09012345678'])(
    'từ chối "%s"',
    (input) => expect(phoneSchema.safeParse(input).success).toBe(false),
  );
});
