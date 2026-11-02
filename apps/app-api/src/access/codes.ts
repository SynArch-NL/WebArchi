// The one-time codes of the sign-in by mail (ADR-0017; the plan's section 9.3): six digits from a
// cryptographic source, valid for ten minutes, for one sign-in, and for the address they were
// mailed to only, so that a code mailed before an admin changed the address neither signs in nor
// verifies the new one; a new code replaces the earlier one, and five wrong entries void it. Kept
// in the app-api's memory as an HMAC of the code under the session key, never in OneDB: they are
// short-lived secrets, not domain data, as the login limits are kept (rate-limit.ts). A restart
// voids every code; several instances would need a shared store (iteration 22).

import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const CODE_DIGITS = 6;
export const CODE_TTL_SECONDS = 10 * 60;
export const CODE_TRIES = 5;

export type CodeCheck = 'accepted' | 'wrong' | 'none';

export interface CodeStore {
  /** A new code for the user at the address it is mailed to, replacing an earlier one; the code. */
  issue(userId: string, email: string, nowSeconds: number): string;
  /**
   * Checks a code entered with an address: `accepted` once (the code is spent), `wrong` while
   * tries are left (the last wrong one voids it; a code mailed to another address is wrong),
   * `none` without a valid code.
   */
  check(userId: string, email: string, code: string, nowSeconds: number): CodeCheck;
}

interface Entry {
  readonly mac: Buffer;
  readonly expiresAt: number;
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
        triesLeft: CODE_TRIES,
      });
      return code;
    },
    check(userId, email, code, nowSeconds) {
      const entry = entries.get(userId);
      if (entry === undefined || entry.expiresAt <= nowSeconds) {
        entries.delete(userId);
        return 'none';
      }
      const given = macOf(userId, email, code.trim());
      if (given.length === entry.mac.length && timingSafeEqual(given, entry.mac)) {
        entries.delete(userId);
        return 'accepted';
      }
      entry.triesLeft -= 1;
      if (entry.triesLeft <= 0) {
        entries.delete(userId);
      }
      return 'wrong';
    },
  };
}

/** The text of the mail with a code: the code, its validity, the web's address, and no link that signs in. */
export function codeMail(
  code: string,
  publicWebUrl: URL | undefined,
): { subject: string; text: string } {
  const web =
    publicWebUrl === undefined ? '' : `\nSign in at ${publicWebUrl.href} and enter it there.\n`;
  return {
    subject: 'Your WebArchi sign-in code',
    text:
      `Your WebArchi sign-in code is ${code}.\n\n` +
      `It is valid for ${String(CODE_TTL_SECONDS / 60)} minutes and for one sign-in.${web}\n` +
      'If you did not ask for it, you can ignore this mail: nobody can sign in without the code.\n',
  };
}
