// The app-api's mail (ADR-0017): one message at a time through SMTP with nodemailer, through
// Microsoft Graph for a Microsoft 365 tenant (graph.ts), or none when no transport is configured,
// in which case every send is refused with `MailUnavailable`. The
// password is read from its file at every send, so that a rotated secret takes effect without a
// restart. Neither the credentials nor the codes, which are sign-in secrets, cross the network in
// the clear: `smtp://` requires STARTTLS (`smtps://` is TLS from the start), unless
// `WEBARCHI_SMTP_ALLOW_PLAINTEXT` allows it for the smoke stack's Mailpit or a development server,
// which the configuration refuses with credentials. The messages are plain text. A send that fails
// throws without the recipient's address (`withoutRecipient`), so that no caller can log it.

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

/**
 * The failure of a transport to send a message, as the log may hold it (#308): what failed, in the
 * transport's words, without the recipient's address. The log names a user by the ID and holds no
 * address that a sign-in sent; a transport's own error does name it (an SMTP refusal lists the
 * recipients it rejected, and the server's response may quote the address).
 */
export class MailTransportError extends Error {
  override readonly name = 'MailTransportError';
  /** The transport's code of the failure, such as `EENVELOPE` or `ETIMEDOUT`. */
  declare readonly code?: string;
  /** The SMTP command that failed. */
  declare readonly command?: string;
  /** The SMTP status of the server's response. */
  declare readonly responseCode?: number;

  constructor(
    message: string,
    details: {
      readonly code?: string;
      readonly command?: string;
      readonly responseCode?: number;
      readonly cause?: MailTransportError;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    if (details.code !== undefined) {
      this.code = details.code;
    }
    if (details.command !== undefined) {
      this.command = details.command;
    }
    if (details.responseCode !== undefined) {
      this.responseCode = details.responseCode;
    }
  }
}

/** How deep the causes of a transport's error are kept. */
const MAX_CAUSES = 3;

/**
 * A transport's error reduced to what the log may hold: its message with the recipient's address
 * taken out, its code, the SMTP command and status, and its causes reduced the same way. Nothing
 * else of the error is kept: not the list of the recipients, not the response as the server sent
 * it, not the original error.
 */
export function withoutRecipient(error: unknown, recipient: string, depth = 0): MailTransportError {
  const address = recipient.trim();
  const clean = (text: string): string =>
    address === '' ? text : text.replaceAll(new RegExp(escapeRegExp(address), 'gi'), '<recipient>');
  if (!(error instanceof Error)) {
    return new MailTransportError(clean(String(error)));
  }
  const { code, command, responseCode, cause } = error as Error & {
    code?: unknown;
    command?: unknown;
    responseCode?: unknown;
  };
  return new MailTransportError(clean(`${error.name}: ${error.message}`), {
    ...(typeof code === 'string' ? { code: clean(code) } : {}),
    ...(typeof command === 'string' ? { command: clean(command) } : {}),
    ...(typeof responseCode === 'number' ? { responseCode } : {}),
    ...(cause === undefined || depth >= MAX_CAUSES
      ? {}
      : { cause: withoutRecipient(cause, recipient, depth + 1) }),
  });
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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
      } catch (error: unknown) {
        throw withoutRecipient(error, message.to);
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
