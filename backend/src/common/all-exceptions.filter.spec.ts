import { ConflictException, NotFoundException } from '@nestjs/common';
import { toErrorBody } from './all-exceptions.filter.js';

describe('toErrorBody', () => {
  it('không lộ nội dung lỗi server', () => {
    const body = toErrorBody(new Error('password=bi-mat'), 'req-1');
    expect(body).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Có lỗi xảy ra, hãy thử lại sau',
      requestId: 'req-1',
    });
  });

  it('giữ mã lỗi riêng của nghiệp vụ', () => {
    const error = new ConflictException({
      code: 'RIDE_ALREADY_ACCEPTED',
      message: 'Chuyến đã có tài xế nhận',
    });
    expect(toErrorBody(error, 'req-1')).toMatchObject({
      statusCode: 409,
      code: 'RIDE_ALREADY_ACCEPTED',
      message: 'Chuyến đã có tài xế nhận',
    });
  });

  it('dùng mã mặc định cho lỗi có sẵn của NestJS', () => {
    expect(toErrorBody(new NotFoundException(), 'req-1').code).toBe(
      'NOT_FOUND',
    );
  });
});
