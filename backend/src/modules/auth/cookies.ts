import type { FastifyReply, FastifyRequest } from 'fastify';
import { appError } from '../../common/app-error.js';
import type { Env } from '../../config/env.js';
import type { IssuedTokens } from './sessions.service.js';

const REFRESH_PATH = '/v1/auth';

/**
 * Tiền tố __Host-/__Secure- khiến trình duyệt từ chối cookie không an toàn,
 * nhưng cần HTTPS nên chỉ dùng trong production.
 */
export function cookieNames(env: Env) {
  return env.NODE_ENV === 'production'
    ? { access: '__Host-access', refresh: '__Secure-refresh' }
    : { access: 'access', refresh: 'refresh' };
}

function baseOptions(env: Env) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
  } as const;
}

export function setAuthCookies(
  reply: FastifyReply,
  env: Env,
  tokens: IssuedTokens,
): void {
  const names = cookieNames(env);
  const options = baseOptions(env);
  reply
    .setCookie(names.access, tokens.accessToken, {
      ...options,
      path: '/',
      maxAge: tokens.accessExpiresInSeconds,
    })
    .setCookie(names.refresh, tokens.refreshToken, {
      ...options,
      path: REFRESH_PATH,
      expires: tokens.sessionExpiresAt,
    });
}

export function clearAuthCookies(reply: FastifyReply, env: Env): void {
  const names = cookieNames(env);
  const options = baseOptions(env);
  reply
    .clearCookie(names.access, { ...options, path: '/' })
    .clearCookie(names.refresh, { ...options, path: REFRESH_PATH });
}

/**
 * Chống CSRF: trình duyệt tự gửi cookie, nên yêu cầu dựa vào cookie phải đến
 * từ chính server này hoặc web đã khai báo. Trang lạ không giả được Origin.
 */
export function assertTrustedOrigin(request: FastifyRequest, env: Env): void {
  const { origin } = request.headers;
  if (origin) {
    if (env.CORS_ORIGINS.includes(origin)) return;
    if (URL.canParse(origin) && new URL(origin).host === request.host) return;
  }
  throw appError(403, 'UNTRUSTED_ORIGIN', 'Yêu cầu đến từ trang không hợp lệ');
}
