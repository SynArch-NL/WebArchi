// The app-api's mail (ADR-0017): one message at a time through SMTP with nodemailer, through
// Microsoft Graph for a Microsoft 365 tenant (graph.ts), or none when no transport is configured,
// in which case every send is refused with `MailUnavailable`. The
// password is read from its file at every send, so that a rotated secret takes effect without a
// restart. Neither the credentials nor the codes, which are sign-in secrets, cross the network in
// the clear: `smtp://` requires STARTTLS (`smtps://` is TLS from the start), unless
// `WEBARCHI_SMTP_ALLOW_PLAINTEXT` allows it for the smoke stack's Mailpit or a development server,
// which the configuration refuses with credentials. The messages are plain text.

import { readFileSync } from 'node:fs';

import { createTransport } from 'nodemailer';

import { AccessError } from '../access/access-error.ts';
import type { SmtpMailConfig } from '../config.ts';

export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface Mailer {
  /** Whether a transport is configured; without one, `send` refuses. */
  readonly available: boolean;
  /** The web's address that a message names, when a transport is configured. */
  readonly publicWebUrl: URL | undefined;
  send(message: MailMessage): Promise<void>;
}

/** No transport: the app-api starts, and whatever needs mail answers 503 MailUnavailable. */
export const NO_MAILER: Mailer = {
  available: false,
  publicWebUrl: undefined,
  send() {
    return Promise.reject(new AccessError('MailUnavailable', 'This installation sends no mail'));
  },
};

/** The time a connection, its greeting, and its socket may take, in milliseconds. */
const SMTP_TIMEOUT_MS = 15_000;

export function createSmtpMailer(config: SmtpMailConfig): Mailer {
  const secure = config.smtpUrl.protocol === 'smtps:';
  const port = Number(config.smtpUrl.port || (secure ? 465 : 587));
  return {
    available: true,
    publicWebUrl: config.publicWebUrl,
    async send(message) {
      const transport = createTransport({
        host: config.smtpUrl.hostname,
        port,
        secure,
        requireTLS: !secure && !config.allowPlaintext,
        connectionTimeout: SMTP_TIMEOUT_MS,
        greetingTimeout: SMTP_TIMEOUT_MS,
        socketTimeout: SMTP_TIMEOUT_MS,
        ...(config.user === undefined || config.passwordFile === undefined
          ? {}
          : {
              auth: {
                user: config.user,
                pass: readFileSync(config.passwordFile, 'utf8').replace(/\r?\n$/, ''),
              },
            }),
      });
      try {
        await transport.sendMail({
          from: config.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
        });
      } finally {
        transport.close();
      }
    },
  };
}

/** A mailer that keeps what it sends, for the tests. */
export function recordingMailer(publicWebUrl = new URL('https://web.example/')): Mailer & {
  readonly sent: MailMessage[];
} {
  const sent: MailMessage[] = [];
  return {
    available: true,
    publicWebUrl,
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve();
    },
  };
}
