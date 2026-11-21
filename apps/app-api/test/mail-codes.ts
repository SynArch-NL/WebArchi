// The one-time codes that the test app mailed (ADR-0017), read from its recording mailer as a
// person reads them from the mail.

import type { recordingMailer } from '../src/mail/mailer.ts';

/** The code of the latest mail to the address, or undefined when none was sent. */
export function latestCode(
  mailer: ReturnType<typeof recordingMailer>,
  to: string,
): string | undefined {
  const mail = [...mailer.sent].reverse().find((message) => message.to === to.toLowerCase());
  // The line of the code alone: a display name in the salutation is never taken for it.
  return mail === undefined ? undefined : /^Uw code is (\d{6})\.\r?$/m.exec(mail.text)?.[1];
}

/** Waits until a mail to the address has come (a code request mails after its answer). */
export async function codeFor(
  mailer: ReturnType<typeof recordingMailer>,
  to: string,
  timeoutMs = 5000,
): Promise<string> {
  const started = Date.now();
  for (;;) {
    const code = latestCode(mailer, to);
    if (code !== undefined) {
      return code;
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(`no code was mailed to ${to}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
