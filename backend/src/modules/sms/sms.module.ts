import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { ConsoleSmsSender } from './console-sms-sender.js';
import { EsmsSmsSender } from './esms-sms-sender.js';
import { SmsSender } from './sms-sender.js';

@Module({
  providers: [
    {
      provide: SmsSender,
      inject: [ENV],
      useFactory: (env: Env): SmsSender =>
        env.SMS_PROVIDER === 'esms'
          ? new EsmsSmsSender(env)
          : new ConsoleSmsSender(),
    },
  ],
  exports: [SmsSender],
})
export class SmsModule {}
