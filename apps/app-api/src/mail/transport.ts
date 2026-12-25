// The transport of an installation's mail (ADR-0017): Microsoft Graph or SMTP, as the configuration
// names it, or none.

import type { MailConfig } from '../config.ts';
import { createGraphMailer } from './graph.ts';
import { NO_MAILER, createSmtpMailer, type Mailer } from './mailer.ts';

/** The configured transport; without one, whatever needs mail answers 503 MailUnavailable. */
export function createMailer(mail: MailConfig | undefined): Mailer {
  if (mail === undefined) {
    return NO_MAILER;
  }
  return mail.transport === 'graph' ? createGraphMailer(mail) : createSmtpMailer(mail);
}
