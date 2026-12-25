import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { appError } from '../../common/app-error.js';
import { ENV, type Env } from '../../config/env.js';
import { AdminLoginService } from './admin-login.service.js';
import { CurrentUser, Public, type AuthUser } from './auth.decorators.js';
import {
  adminLoginSchema,
  idSchema,
  refreshSchema,
  requestEmailOtpSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from './auth.schemas.js';
import {
  assertTrustedOrigin,
  clearAuthCookies,
  cookieNames,
  setAuthCookies,
} from './cookies.js';
import { OtpService } from './otp.service.js';
import { SessionsService } from './sessions.service.js';

/** Số lần gọi mỗi phút từ một IP. */
const perMinute = (limit: number) =>
  Throttle({ default: { limit, ttl: 60_000 } });

@ApiTags('Auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly adminLogin: AdminLoginService,
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @perMinute(20)
  @Post('otp/request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Gửi mã OTP đến số điện thoại' })
  requestOtp(
    @Body({ schema: requestOtpSchema }) body: z.infer<typeof requestOtpSchema>,
    @Req() request: FastifyRequest,
  ) {
    return this.otp.request({ phone: body.phone }, request.ip);
  }

  @Public()
  @perMinute(20)
  @Post('otp/email/request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Gửi mã OTP đến email' })
  requestEmailOtp(
    @Body({ schema: requestEmailOtpSchema })
    body: z.infer<typeof requestEmailOtpSchema>,
    @Req() request: FastifyRequest,
  ) {
    return this.otp.request({ email: body.email }, request.ip);
  }

  @Public()
  @perMinute(30)
  @Post('otp/verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Xác nhận OTP, đăng nhập hoặc tạo tài khoản' })
  async verifyOtp(
    @Body({ schema: verifyOtpSchema }) body: z.infer<typeof verifyOtpSchema>,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.otp.verify(body.challengeId, body.code);
    if (result.blocked) {
      throw appError(403, 'ACCOUNT_BLOCKED', 'Tài khoản đã bị khóa');
    }
    const tokens = await this.sessions.create(result.userId, 'mobile', {
      ip: request.ip,
      userAgent: request.headers['user-agent'],
      deviceName: body.deviceName,
    });
    return { ...tokens, isNewUser: result.isNewUser };
  }

  @Public()
  @perMinute(10)
  @Post('admin/login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Quản trị đăng nhập, token nằm trong cookie' })
  async loginAdmin(
    @Body({ schema: adminLoginSchema }) body: z.infer<typeof adminLoginSchema>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    assertTrustedOrigin(request, this.env);
    const userId = await this.adminLogin.verify(
      body.email,
      body.password,
      body.code,
      request.ip,
    );
    const tokens = await this.sessions.create(userId, 'web', {
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    });
    setAuthCookies(reply, this.env, tokens);
    return { sessionExpiresAt: tokens.sessionExpiresAt };
  }

  @Public()
  @perMinute(60)
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Đổi refresh token lấy cặp token mới' })
  async refresh(
    @Body({ schema: refreshSchema }) body: z.infer<typeof refreshSchema>,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    if (body?.refreshToken) {
      return this.sessions.refresh(body.refreshToken, 'mobile');
    }
    const cookie = request.cookies[cookieNames(this.env).refresh];
    if (!cookie) {
      throw appError(401, 'INVALID_REFRESH_TOKEN', 'Bạn cần đăng nhập lại');
    }
    assertTrustedOrigin(request, this.env);
    const tokens = await this.sessions.refresh(cookie, 'web');
    setAuthCookies(reply, this.env, tokens);
    return { sessionExpiresAt: tokens.sessionExpiresAt };
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Đăng xuất thiết bị này' })
  async logout(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.sessions.revokeOne(user.id, user.sessionId);
    clearAuthCookies(reply, this.env);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiOperation({ summary: 'Đăng xuất mọi thiết bị' })
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.sessions.revokeAll(user.id, 'logout_all');
    clearAuthCookies(reply, this.env);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Danh sách thiết bị đang đăng nhập' })
  listSessions(@CurrentUser() user: AuthUser) {
    return this.sessions.list(user);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Đăng xuất một thiết bị khác của mình' })
  async revokeSession(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ) {
    if (!(await this.sessions.revokeOne(user.id, id))) {
      throw appError(404, 'SESSION_NOT_FOUND', 'Không tìm thấy phiên này');
    }
  }
}
