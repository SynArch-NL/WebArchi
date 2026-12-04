// The app-api's mail (ADR-0017): one message at a time through SMTP with nodemailer, through
// Microsoft Graph for a Microsoft 365 tenant (graph.ts), or none when no transport is configured,
// in which case every send is refused with `MailUnavailable`. The
// password is read from its file at every send, so that a rotated secret takes effect without a
// restart. Neither the credentials nor the codes, which are sign-in secrets, cross the network in
// the clear: `smtp://` requires STARTTLS (`smtps://` is TLS from the start), unless
// `WEBARCHI_SMTP_ALLOW_PLAINTEXT` allows it for the smoke stack's Mailpit or a development server,
// which the configuration refuses with credentials. The messages are plain text. A send that fails
// throws an error built without the transport's or the server's text (`reducedMailError`), so that
// no caller can log the recipient's address in any form.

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
 * The failure of a transport to send a message, as the log may hold it (#308): which step failed
 * and the server's numeric answer, and no text of the transport or the server. The log names a user
 * by the ID and holds no address that a sign-in sent; a transport's own error does name it (an SMTP
 * refusal lists the recipients it rejected, and the server's response may quote the address, in the
 * form it was sent or another).
 */
export class MailTransportError extends Error {
  override readonly name = 'MailTransportError';
  /** The transport's code of the failure, such as `EENVELOPE` or `ETIMEDOUT`. */
  declare readonly code?: string;
  /** The system's code that the transport replaced by its own, such as `ECONNREFUSED`. */
  declare readonly systemCode?: string;
  /** The SMTP command that failed. */
  declare readonly command?: string;
  /** The SMTP status of the server's response. */
  declare readonly responseCode?: number;
  /** The enhanced status of the server's response (RFC 3463), such as `5.1.1`. */
  declare readonly enhancedStatus?: string;

  constructor(
    message: string,
    details: {
      readonly code?: string;
      readonly systemCode?: string;
      readonly command?: string;
      readonly responseCode?: number;
      readonly enhancedStatus?: string;
      readonly cause?: MailTransportError;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    if (details.code !== undefined) {
      this.code = details.code;
    }
    if (details.systemCode !== undefined) {
      this.systemCode = details.systemCode;
    }
    if (details.command !== undefined) {
      this.command = details.command;
    }
    if (details.responseCode !== undefined) {
      this.responseCode = details.responseCode;
    }
    if (details.enhancedStatus !== undefined) {
      this.enhancedStatus = details.enhancedStatus;
    }
  }
}

/** How deep the causes of a transport's error are kept. */
const MAX_CAUSES = 3;

// What a field of a transport's error must look like to be kept. None of these forms can hold an
// e-mail address, a code of a mail, or a token: a field that does not match is dropped.
/** The name of an error class, such as `TypeError` or `TimeoutError`. */
const ERROR_NAME = /^(?:[A-Z][A-Za-z]{0,40})?Error$/;
/** A code of the transport or the system, such as `EENVELOPE` or `UND_ERR_SOCKET`. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,40}$/;
/** The steps of an SMTP conversation as the transport names them. */
const SMTP_COMMAND =
  /^(?:API|CONN|EHLO|HELO|LHLO|STARTTLS|MAIL FROM|RCPT TO|DATA|RSET|AUTH [A-Z0-9-]{1,20})$/;
/** The enhanced status at the start of a server's response, after its status. */
const ENHANCED_STATUS = /^\d{3}[ -](\d\.\d{1,3}\.\d{1,3})(?=\s|$)/;

const REFUSED_ENVELOPE = 'The mail server refused the sender or the recipient';
const NO_CONNECTION = 'The connection to the mail server failed';
const NO_ANSWER_IN_TIME = 'The mail server did not answer in time';
const NAME_NOT_RESOLVED = "The mail server's name could not be resolved";
const NOT_SENT = 'The mail could not be sent';

/** One fixed sentence per kind of failure, by the code of the transport or the system. */
const SENTENCE_OF_CODE: Readonly<Record<string, string>> = {
  EENVELOPE: REFUSED_ENVELOPE,
  EMESSAGE: 'The mail server refused the message',
  EAUTH: 'The sign-in to the mail server failed',
  ETLS: 'TLS with the mail server could not be started',
  EREQUIRETLS: 'TLS with the mail server could not be started',
  EPROTOCOL: 'The mail server answered out of turn',
  ECONNECTION: NO_CONNECTION,
  ESOCKET: NO_CONNECTION,
  ECONNREFUSED: NO_CONNECTION,
  ECONNRESET: NO_CONNECTION,
  EHOSTUNREACH: NO_CONNECTION,
  ENETUNREACH: NO_CONNECTION,
  EPIPE: NO_CONNECTION,
  UND_ERR_SOCKET: NO_CONNECTION,
  ETIMEDOUT: NO_ANSWER_IN_TIME,
  UND_ERR_CONNECT_TIMEOUT: NO_ANSWER_IN_TIME,
  UND_ERR_HEADERS_TIMEOUT: NO_ANSWER_IN_TIME,
  EDNS: NAME_NOT_RESOLVED,
  ENOTFOUND: NAME_NOT_RESOLVED,
  EAI_AGAIN: NAME_NOT_RESOLVED,
};

/** The same for an error that has no code, by the name of its class. */
const SENTENCE_OF_NAME: Readonly<Record<string, string>> = {
  TimeoutError: NO_ANSWER_IN_TIME,
  AbortError: NO_ANSWER_IN_TIME,
};

function matching(value: unknown, form: RegExp): string | undefined {
  return typeof value === 'string' && form.test(value) ? value : undefined;
}

/**
 * A transport's error reduced to what the log may hold. The reduced error is built from fields
 * that cannot hold an address: the name of the error's class, the code of the transport and of the
 * system, the SMTP command and the status of the server's response with its enhanced status, one
 * fixed sentence per kind of failure, and its causes built the same way. The transport's own
 * message and the server's response are not kept, nor the list of the recipients or the original
 * error: the server may quote the address in another form than the one that was sent to it (a
 * domain in its ASCII form, a local part without its quotes, the mailbox alone), so no form of it
 * can be taken out of a text reliably.
 */
export function reducedMailError(error: unknown, depth = 0): MailTransportError {
  if (!(error instanceof Error)) {
    return new MailTransportError(`${NOT_SENT} (no error was given)`);
  }
  const fields = error as Error & {
    code?: unknown;
    originalCode?: unknown;
    command?: unknown;
    responseCode?: unknown;
    response?: unknown;
  };
  const name = matching(error.name, ERROR_NAME) ?? 'Error';
  const code = matching(fields.code, ERROR_CODE);
  const systemCode = matching(fields.originalCode, ERROR_CODE);
  const command = matching(fields.command, SMTP_COMMAND);
  const responseCode =
    typeof fields.responseCode === 'number' &&
    Number.isInteger(fields.responseCode) &&
    fields.responseCode >= 100 &&
    fields.responseCode <= 599
      ? fields.responseCode
      : undefined;
  const enhancedStatus =
    responseCode === undefined || typeof fields.response !== 'string'
      ? undefined
      : ENHANCED_STATUS.exec(fields.response)?.[1];
  const sentence =
    (code === undefined ? undefined : SENTENCE_OF_CODE[code]) ??
    (systemCode === undefined ? undefined : SENTENCE_OF_CODE[systemCode]) ??
    SENTENCE_OF_NAME[name] ??
    NOT_SENT;
  const facts = [
    [name, code, systemCode].filter((part) => part !== undefined).join(' '),
    ...(command === undefined ? [] : [`at ${command}`]),
    ...(responseCode === undefined
      ? []
      : [
          `answer ${String(responseCode)}${enhancedStatus === undefined ? '' : ` ${enhancedStatus}`}`,
        ]),
  ];
  return new MailTransportError(`${sentence} (${facts.join(', ')})`, {
    ...(code === undefined ? {} : { code }),
    ...(systemCode === undefined ? {} : { systemCode }),
    ...(command === undefined ? {} : { command }),
    ...(responseCode === undefined ? {} : { responseCode }),
    ...(enhancedStatus === undefined ? {} : { enhancedStatus }),
    ...(error.cause === undefined || depth >= MAX_CAUSES
      ? {}
      : { cause: reducedMailError(error.cause, depth + 1) }),
  });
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
        throw reducedMailError(error);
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
