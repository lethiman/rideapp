import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from '../audit/audit.module.js';
import { EmailModule } from '../email/email.module.js';
import { SmsModule } from '../sms/sms.module.js';
import { AdminLoginService } from './admin-login.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { OtpService } from './otp.service.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [
    AuditModule,
    SmsModule,
    EmailModule,
    // Đếm trong bộ nhớ của từng máy chủ. Chuyển sang Redis khi chạy nhiều máy.
    ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }]),
  ],
  controllers: [AuthController],
  providers: [
    OtpService,
    AdminLoginService,
    SessionsService,
    // Thứ tự quan trọng: chặn gọi quá nhiều trước khi hỏi CSDL.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SessionsService],
})
export class AuthModule {}
