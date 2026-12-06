// A mailer that keeps what it sends, for the tests (moved out of the production mail module, #329).

import type { MailMessage, Mailer } from '../src/mail/mailer.ts';

export type RecordingMailer = Mailer & { readonly sent: MailMessage[] };

export function recordingMailer(publicWebUrl = new URL('https://web.example/')): RecordingMailer {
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
