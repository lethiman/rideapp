import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  sql,
} from 'drizzle-orm';
import { appError } from '../../common/app-error.js';
import { ENV, type Env } from '../../config/env.js';
import { DATABASE, type Database } from '../../database/database.module.js';
import {
  otpChallenges,
  userRoles,
  users,
} from '../../database/schema/index.js';
import { EmailSender } from '../email/email-sender.js';
import { SmsSender } from '../sms/sms-sender.js';

const CODE_SECONDS = 5 * 60;
const RESEND_SECONDS = 60;
const MAX_ATTEMPTS = 5;
const MAX_PER_TARGET_PER_HOUR = 5;
/** Để cao vì nhiều thuê bao di động dùng chung một IP của nhà mạng. */
const MAX_PER_IP_PER_HOUR = 100;

/** Nơi nhận mã. */
export type OtpTarget =
  { phone: string; email?: undefined } | { email: string; phone?: undefined };

const invalidOtp = () =>
  appError(401, 'INVALID_OTP', 'Mã xác thực không đúng hoặc đã hết hạn');

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly sms: SmsSender,
    private readonly email: EmailSender,
  ) {}

  async request(target: OtpTarget, ip: string) {
    if (target.email && !this.email.enabled) {
      throw appError(
        503,
        'EMAIL_OTP_DISABLED',
        'Đăng nhập bằng email đang tạm tắt',
      );
    }
    const { phone, email } = target;
    const sameTarget = phone
      ? eq(otpChallenges.phone, phone)
      : eq(otpChallenges.email, email!);
    const id = randomUUID();
    const code = String(randomInt(1_000_000)).padStart(6, '0');

    await this.db.transaction(async (tx) => {
      // Cùng một nơi nhận thì xếp hàng, để gửi dồn dập không vượt được giới hạn.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`otp:${phone ?? email}`}, 0))`,
      );
      const lastHour = gt(
        otpChallenges.createdAt,
        sql`now() - interval '1 hour'`,
      );
      const recent = await tx
        .select({ createdAt: otpChallenges.createdAt })
        .from(otpChallenges)
        .where(and(sameTarget, lastHour))
        .orderBy(desc(otpChallenges.createdAt));
      const [byIp] = await tx
        .select({ total: count() })
        .from(otpChallenges)
        .where(and(eq(otpChallenges.ip, ip), lastHour));

      if (recent.length) {
        const elapsed = (Date.now() - recent[0].createdAt.getTime()) / 1000;
        if (elapsed < RESEND_SECONDS) {
          throw appError(
            429,
            'OTP_RESEND_TOO_SOON',
            'Hãy đợi một chút rồi yêu cầu mã mới',
            { retryAfterSeconds: Math.ceil(RESEND_SECONDS - elapsed) },
          );
        }
      }
      if (
        recent.length >= MAX_PER_TARGET_PER_HOUR ||
        byIp.total >= MAX_PER_IP_PER_HOUR
      ) {
        throw appError(
          429,
          'OTP_LIMIT_REACHED',
          'Bạn đã yêu cầu quá nhiều mã, hãy thử lại sau một giờ',
        );
      }
      await tx.insert(otpChallenges).values({
        id,
        phone,
        email,
        ip,
        codeHash: this.hash(id, code),
        expiresAt: sql`now() + make_interval(secs => ${CODE_SECONDS})`,
      });
    });

    // Gửi sau khi transaction kết thúc, để nhà cung cấp chậm không giữ kết nối CSDL.
    try {
      if (phone) {
        await this.sms.sendOtp({ phone, code, requestId: id });
      } else if (!(await this.isStaff(email!))) {
        // Quản trị phải vào bằng mật khẩu và mã 2 lớp. Vẫn trả lời như thường,
        // để người lạ không dò được email nào là quản trị.
        await this.email.sendOtp({ email: email!, code });
      }
    } catch (error) {
      this.logger.error(error);
      throw appError(
        503,
        phone ? 'SMS_UNAVAILABLE' : 'EMAIL_UNAVAILABLE',
        'Chưa gửi được mã, hãy thử lại sau ít phút',
      );
    }
    return {
      challengeId: id,
      expiresInSeconds: CODE_SECONDS,
      resendAfterSeconds: RESEND_SECONDS,
    };
  }

  /** Xác nhận mã, tạo tài khoản khách nếu số hoặc email chưa có. */
  async verify(challengeId: string, code: string) {
    // Tăng số lần thử trước khi so mã, nên thử song song cũng không quá 5 lần.
    const [challenge] = await this.db
      .update(otpChallenges)
      .set({ attempts: sql`${otpChallenges.attempts} + 1` })
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          isNull(otpChallenges.consumedAt),
          gt(otpChallenges.expiresAt, sql`now()`),
          lt(otpChallenges.attempts, MAX_ATTEMPTS),
        ),
      )
      .returning();
    if (!challenge) throw invalidOtp();
    const expected = Buffer.from(challenge.codeHash);
    if (!timingSafeEqual(expected, Buffer.from(this.hash(challengeId, code)))) {
      throw invalidOtp();
    }

    const { phone, email } = challenge;
    // Kiểm tra lại, vì email có thể vừa được cấp quyền quản trị sau khi gửi mã.
    if (email && (await this.isStaff(email))) throw invalidOtp();

    return this.db.transaction(async (tx) => {
      // Mã đúng cũng chỉ dùng được một lần.
      const consumed = await tx
        .update(otpChallenges)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(otpChallenges.id, challengeId),
            isNull(otpChallenges.consumedAt),
          ),
        )
        .returning({ id: otpChallenges.id });
      if (!consumed.length) throw invalidOtp();

      const [created] = await tx
        .insert(users)
        .values({ phone, email })
        .onConflictDoNothing()
        .returning();
      if (created) {
        await tx
          .insert(userRoles)
          .values({ userId: created.id, role: 'customer' });
        return { userId: created.id, isNewUser: true };
      }
      const [existing] = await tx
        .select()
        .from(users)
        .where(phone ? eq(users.phone, phone) : eq(users.email, email!));
      return {
        userId: existing.id,
        isNewUser: false,
        blocked: existing.status === 'blocked',
      };
    });
  }

  private async isStaff(email: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: users.id })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .where(
        and(
          eq(users.email, email),
          inArray(userRoles.role, ['admin', 'support']),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  private hash(challengeId: string, code: string): string {
    return createHmac('sha256', this.env.OTP_SECRET)
      .update(`${challengeId}:${code}`)
      .digest('base64url');
  }
}
