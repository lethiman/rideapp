import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { appError } from '../../common/app-error.js';
import { ENV, type Env } from '../../config/env.js';
import type { UserRole } from '../../database/schema/index.js';
import { IS_PUBLIC, ROLES, type AuthedRequest } from './auth.decorators.js';
import { assertTrustedOrigin, cookieNames } from './cookies.js';
import { SessionsService } from './sessions.service.js';

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/** Chạy cho mọi API: xác thực, chống CSRF, rồi kiểm tra vai trò. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const user = await this.authenticate(request);
    if (!user) {
      throw appError(401, 'UNAUTHORIZED', 'Bạn cần đăng nhập');
    }
    request.user = user;

    const required = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      ROLES,
      targets,
    );
    if (required && !required.some((role) => user.roles.includes(role))) {
      throw appError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện');
    }
    return true;
  }

  private async authenticate(request: AuthedRequest) {
    const header = request.headers.authorization;
    if (header) {
      const [scheme, token] = header.split(' ');
      return scheme.toLowerCase() === 'bearer' && token
        ? this.sessions.authenticate(token)
        : null;
    }
    const token = request.cookies[cookieNames(this.env).access];
    if (!token) return null;
    if (!SAFE_METHODS.includes(request.method)) {
      assertTrustedOrigin(request, this.env);
    }
    return this.sessions.authenticate(token);
  }
}
