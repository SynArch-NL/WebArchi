// The smoke stack's Mailpit (ADR-0017): the one-time codes the app-api mails, read through
// Mailpit's API on the loopback interface, as a person reads them from the mail. For the smoke
// suite, the measurements, and the GUI tests; the preview has no Mailpit.

/** Mailpit's API of the smoke stack (`WEBARCHI_SMOKE_MAILPIT_URL` points elsewhere). */
export const SMOKE_MAILPIT_URL = process.env.WEBARCHI_SMOKE_MAILPIT_URL ?? 'http://127.0.0.1:8026';

/**
 * The code in a mail's text, or undefined: the code of the line "Uw code is <code>." alone, so that
 * no other text of the mail, such as a display name in the salutation, is taken for it.
 * @param {string | null | undefined} text
 */
export function codeIn(text) {
  return /^Uw code is (\d{6})\.\r?$/m.exec(text ?? '')?.[1];
}

/**
 * The mails to the address that came after `after` (milliseconds since the epoch, with a second's
 * allowance for the clocks), newest first, as Mailpit's search lists them.
 * @param {{ to: string, after?: number, mailpitUrl?: string, fetch?: typeof fetch }} options
 * @returns {Promise<Array<{ ID: string, Created: string }>>}
 */
export async function mailsTo({
  to,
  after = 0,
  mailpitUrl = SMOKE_MAILPIT_URL,
  fetch: doFetch = globalThis.fetch,
}) {
  const query = encodeURIComponent(`to:"${to.trim().toLowerCase()}"`);
  const response = await doFetch(`${mailpitUrl}/api/v1/search?query=${query}&limit=10`, {
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) {
    throw new Error(`Mailpit's search answered HTTP ${response.status}`);
  }
  const { messages = [] } = /** @type {{ messages?: Array<{ ID: string, Created: string }> }} */ (
    await response.json()
  );
  return messages
    .filter((message) => Date.parse(message.Created) >= after - 1_000)
    .sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created));
}

/**
 * The IDs of the mails the address holds now: given to `codeFor` as `except`, so that it waits for
 * a mail that comes after them. The app-api mails a requested code after its `202` answer, so a
 * mail of a step just before could otherwise still be the newest one within the clocks' allowance.
 * @param {{ to: string, mailpitUrl?: string, fetch?: typeof fetch }} options
 * @returns {Promise<string[]>}
 */
export async function mailMark({
  to,
  mailpitUrl = SMOKE_MAILPIT_URL,
  fetch: doFetch = globalThis.fetch,
}) {
  return (await mailsTo({ to, mailpitUrl, fetch: doFetch })).map((mail) => mail.ID);
}

/**
 * Waits for the newest mail to the address that came after `after` and is none of `except` (a
 * `mailMark`), and answers its code.
 * @param {{ to: string, after?: number, except?: readonly string[], mailpitUrl?: string, timeoutMs?: number, fetch?: typeof fetch }} options
 * @returns {Promise<string>}
 */
export async function codeFor({
  to,
  after = 0,
  except = [],
  mailpitUrl = SMOKE_MAILPIT_URL,
  timeoutMs = 20_000,
  fetch: doFetch = globalThis.fetch,
}) {
  const deadline = Date.now() + timeoutMs;
  const seen = new Set(except);
  for (;;) {
    const [newest] = (await mailsTo({ to, after, mailpitUrl, fetch: doFetch })).filter(
      (mail) => !seen.has(mail.ID),
    );
    if (newest !== undefined) {
      const full = await doFetch(`${mailpitUrl}/api/v1/message/${newest.ID}`, {
        signal: AbortSignal.timeout(5_000),
      });
      const code = codeIn(/** @type {{ Text?: string }} */ (await full.json()).Text);
      if (code !== undefined) {
        return code;
      }
    }
    if (Date.now() > deadline) {
      throw new Error(`no code was mailed to ${to.trim().toLowerCase()} within ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
