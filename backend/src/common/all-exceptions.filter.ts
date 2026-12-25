import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

export interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
}

const DEFAULTS: Record<number, [code: string, message: string]> = {
  400: ['BAD_REQUEST', 'Dữ liệu gửi lên không hợp lệ'],
  401: ['UNAUTHORIZED', 'Bạn cần đăng nhập'],
  403: ['FORBIDDEN', 'Bạn không có quyền thực hiện'],
  404: ['NOT_FOUND', 'Không tìm thấy'],
  409: ['CONFLICT', 'Dữ liệu đã thay đổi, hãy tải lại'],
  413: ['PAYLOAD_TOO_LARGE', 'Dữ liệu gửi lên quá lớn'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Định dạng dữ liệu không được hỗ trợ'],
  429: ['TOO_MANY_REQUESTS', 'Bạn thao tác quá nhanh, hãy thử lại sau'],
  503: ['SERVICE_UNAVAILABLE', 'Hệ thống tạm thời chưa sẵn sàng'],
};
const INTERNAL: [string, string] = [
  'INTERNAL_ERROR',
  'Có lỗi xảy ra, hãy thử lại sau',
];

/** Lỗi của Fastify (JSON hỏng, body quá lớn...) không phải HttpException. */
function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  const status = (exception as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : 500;
}

export function toErrorBody(exception: unknown, requestId: string): ErrorBody {
  const statusCode = statusOf(exception);
  const [code, message] =
    DEFAULTS[statusCode] ??
    (statusCode >= 500 ? INTERNAL : ['REQUEST_ERROR', 'Yêu cầu không hợp lệ']);
  const body: ErrorBody = { statusCode, code, message, requestId };

  // Mã trong dự án có thể ném HttpException({ code, message, details }).
  if (exception instanceof HttpException) {
    const response = exception.getResponse();
    if (typeof response === 'object' && response !== null) {
      const custom = response as Partial<ErrorBody>;
      if (typeof custom.code === 'string') {
        body.code = custom.code;
        if (typeof custom.message === 'string') body.message = custom.message;
        if (custom.details !== undefined) body.details = custom.details;
      } else if (statusCode === 400 && Array.isArray(custom.message)) {
        body.details = custom.message;
      }
    }
  }
  return body;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const requestId = http.getRequest<FastifyRequest>().id;
    const reply = http.getResponse<FastifyReply>();
    const body = toErrorBody(exception, requestId);

    // Chi tiết lỗi server chỉ nằm trong log, không trả cho người dùng.
    if (body.statusCode >= 500) {
      this.logger.error({ requestId, err: exception });
    }
    if (!reply.sent) void reply.status(body.statusCode).send(body);
  }
}
