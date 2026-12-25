import { HttpException } from '@nestjs/common';

/** Lỗi nghiệp vụ có mã riêng để app phân biệt, không phải dò theo câu chữ. */
export function appError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): HttpException {
  return new HttpException({ code, message, details }, status);
}
