// The one-time codes of the sign-in by mail (ADR-0017; the plan's section 9.3): eight digits (#296)
// from a cryptographic source, valid for ten minutes, for one sign-in, and for the address they were
// mailed to only, so that a code mailed before an admin changed the address neither signs in nor
// verifies the new one; a new code replaces the earlier one. Five wrong entries of one client leave
// that client no other try, and twenty-five in all void the code, so that a stranger's entries do
// not take the user's (#296). Kept in the app-api's memory as an HMAC of the code under the session
// key, never in OneDB: they are short-lived secrets, not domain data, as the limits are kept
// (rate-limit.ts). A restart voids every code; several instances would need a shared store
// (iteration 22).

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import { oneLineName } from './display-name.ts';

export const CODE_DIGITS = 8;
export const CODE_TTL_SECONDS = 10 * 60;
/** The wrong entries of one code that a client may make. */
export const CODE_TRIES_PER_CLIENT = 5;
/** The wrong entries of one code by every client together: those of five clients. */
export const CODE_TRIES = 5 * CODE_TRIES_PER_CLIENT;

export type CodeCheck = 'accepted' | 'wrong' | 'none';

export interface CodeStore {
  /** A new code for the user at the address it is mailed to, replacing an earlier one; the code. */
  issue(userId: string, email: string, nowSeconds: number): string;
  /**
   * Checks a code that a client entered with an address: `accepted` once (the code is spent),
   * `wrong` while the client has tries left (a code mailed to another address is wrong), `none`
   * without a valid code, or once the client has spent its tries at it.
   */
  check(userId: string, email: string, code: string, client: string, nowSeconds: number): CodeCheck;
}

interface Entry {
  readonly mac: Buffer;
  readonly expiresAt: number;
  /** The wrong entries by client, of at most as many clients as there are tries in all. */
  readonly wrong: Map<string, number>;
  triesLeft: number;
}

export function createCodeStore(options: { readonly key: Buffer }): CodeStore {
  const entries = new Map<string, Entry>();
  // The address is part of what the MAC covers: a code counts for the address it was mailed to.
  const macOf = (userId: string, email: string, code: string) =>
    createHmac('sha256', options.key)
      .update(`webarchi-code:${userId}:${email.trim().toLowerCase()}:${code}`)
      .digest();

  /** Forgets what has expired, so that the map does not grow with every address ever asked. */
  function prune(nowSeconds: number): void {
    for (const [userId, entry] of entries) {
      if (entry.expiresAt <= nowSeconds) {
        entries.delete(userId);
      }
    }
  }

  return {
    issue(userId, email, nowSeconds) {
      prune(nowSeconds);
      const code = String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0');
      entries.set(userId, {
        mac: macOf(userId, email, code),
        expiresAt: nowSeconds + CODE_TTL_SECONDS,
        wrong: new Map(),
        triesLeft: CODE_TRIES,
      });
      return code;
    },
    check(userId, email, code, client, nowSeconds) {
      const entry = entries.get(userId);
      if (entry === undefined || entry.expiresAt <= nowSeconds) {
        entries.delete(userId);
        return 'none';
      }
      const wrong = entry.wrong.get(client) ?? 0;
      if (wrong >= CODE_TRIES_PER_CLIENT) {
        return 'none';
      }
      const given = macOf(userId, email, code.trim());
      if (given.length === entry.mac.length && timingSafeEqual(given, entry.mac)) {
        entries.delete(userId);
        return 'accepted';
      }
      entry.wrong.set(client, wrong + 1);
      entry.triesLeft -= 1;
      if (entry.triesLeft <= 0) {
        entries.delete(userId);
      }
      return 'wrong';
    },
  };
}

/**
 * The web's address as the mail writes it: without the slash of a bare origin, and at the end of its
 * line with nothing after it, so that whatever reads the address up to the next white space reads
 * the address alone.
 */
function webAddress(publicWebUrl: URL): string {
  return publicWebUrl.pathname === '/' && publicWebUrl.search === '' && publicWebUrl.hash === ''
    ? publicWebUrl.origin
    : publicWebUrl.href;
}

/** The line between the Dutch letter and its translation; not `-- `, which begins a signature. */
const LETTER_SEPARATOR = '----------';

/**
 * The mail with a code: a letter to the user by the display name, with the code, its validity, the
 * web's address, and no link that signs in (ADR-0017). A display name is stored as one line with a
 * visible character (display-name.ts); one stored before that rule is written on one line here too,
 * and the address stands in for one without a visible character. The letter is Dutch, as the installation's
 * users are, with its English translation below it, while the interface is English (ADR-0013; the
 * decision is in the ADR index). The subject is Dutch alone.
 */
export function codeMail(
  code: string,
  user: { readonly displayName: string; readonly email: string },
  publicWebUrl: URL | undefined,
): { subject: string; text: string } {
  const name = oneLineName(user.displayName) ?? user.email;
  const minutes = String(CODE_TTL_SECONDS / 60);
  const web = publicWebUrl === undefined ? undefined : webAddress(publicWebUrl);
  return {
    subject: 'Uw aangevraagde WebArchi inlogcode.',
    text: [
      `Beste ${name},`,
      '',
      'Hierbij verzenden we uw aangevraagde code om in te loggen op WebArchi.',
      `Uw code is ${code}.`,
      `Deze is ${minutes} minuten geldig.${web === undefined ? '' : ` Gebruik hem om in te loggen op ${web}`}`,
      '',
      'Als u de code niet verzocht hebt kunt u deze mail als niet verzonden beschouwen.',
      '',
      'Met vriendelijke groeten,',
      '',
      'WebArchi',
      '',
      LETTER_SEPARATOR,
      '',
      `Dear ${name},`,
      '',
      'We are sending you the code you requested to sign in to WebArchi.',
      `Your code is ${code}.`,
      `It is valid for ${minutes} minutes.${web === undefined ? '' : ` Use it to sign in at ${web}`}`,
      '',
      'If you did not request the code, you can disregard this mail.',
      '',
      'Kind regards,',
      '',
      'WebArchi',
      '',
    ].join('\n'),
  };
}
