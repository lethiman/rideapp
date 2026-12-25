import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { UserRole } from '../../database/schema/index.js';

export interface AuthUser {
  id: string;
  sessionId: string;
  roles: UserRole[];
}

export type AuthedRequest = FastifyRequest & { user?: AuthUser };

export const IS_PUBLIC = 'auth:public';
export const ROLES = 'auth:roles';

/** Mọi API đều cần đăng nhập, trừ khi có @Public(). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Cần ít nhất một trong các vai trò. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthUser => {
    const { user } = context.switchToHttp().getRequest<AuthedRequest>();
    if (!user) throw new Error('@CurrentUser() dùng trên API @Public()');
    return user;
  },
);
