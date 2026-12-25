import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env.js';
import { ConsoleEmailSender } from './console-email-sender.js';
import { DisabledEmailSender } from './disabled-email-sender.js';
import { EmailSender } from './email-sender.js';
import { SmtpEmailSender } from './smtp-email-sender.js';

function createSender(env: Env): EmailSender {
  switch (env.EMAIL_PROVIDER) {
    case 'smtp':
      return new SmtpEmailSender(env);
    case 'console':
      return new ConsoleEmailSender();
    case 'off':
      return new DisabledEmailSender();
  }
}

@Module({
  providers: [
    { provide: EmailSender, inject: [ENV], useFactory: createSender },
  ],
  exports: [EmailSender],
})
export class EmailModule {}
