// Passwords (ADR-0016, decisions 5.6 and 5.7): scrypt from Node's crypto with OWASP's parameters,
// stored as `scrypt$<N>$<r>$<p>$<salt>$<hash>` in base64url; verified in constant time, and against
// a fixed dummy hash when there is no user, so that every refusal takes as long. The policy: 12 to
// 128 characters, nothing else, and not the address or the username. The server generates passwords in a typeable
// form, for an admin to hand over.

import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

/** OWASP's parameters for scrypt: N = 2^17, r = 8, p = 1; the memory is 128 * N * r = 128 MiB. */
export const SCRYPT_PARAMETERS = { N: 2 ** 17, r: 8, p: 1 } as const;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const MAX_MEMORY = 128 * SCRYPT_PARAMETERS.N * SCRYPT_PARAMETERS.r + 1024 * 1024;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** The message of a refusal, as the routes answer it with 400 WeakPassword. */
export const PASSWORD_PROBLEM_MESSAGES: Readonly<Record<PasswordProblem, string>> = {
  TooShort: `The password must have at least ${String(PASSWORD_MIN_LENGTH)} characters`,
  TooLong: `The password may have at most ${String(PASSWORD_MAX_LENGTH)} characters`,
  EqualsLogin: 'The password may not be the e-mail address or the username',
};

export type PasswordProblem = 'TooShort' | 'TooLong' | 'EqualsLogin';

/**
 * The policy (NIST SP 800-63B): length counted in code points, no composition rules, and not the
 * address or the username in any case. `undefined` when the password is acceptable.
 */
/** The policy (decision 5.7): the length, and not one of the user's logins (the address, a username). */
export function checkPassword(
  password: string,
  ...logins: readonly (string | undefined)[]
): PasswordProblem | undefined {
  const length = Array.from(password).length;
  if (length < PASSWORD_MIN_LENGTH) {
    return 'TooShort';
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return 'TooLong';
  }
  if (logins.some((login) => password.toLowerCase() === login?.toLowerCase())) {
    return 'EqualsLogin';
  }
  return undefined;
}

interface ScryptParameters {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

function derive(
  password: string,
  salt: Buffer,
  parameters: ScryptParameters = SCRYPT_PARAMETERS,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFC'),
      salt,
      KEY_LENGTH,
      { ...parameters, maxmem: MAX_MEMORY },
      (error, key) => {
        if (error) {
          reject(error);
        } else {
          resolve(key);
        }
      },
    );
  });
}

/** The stored form of a new password. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt);
  const { N, r, p } = SCRYPT_PARAMETERS;
  return `scrypt$${String(N)}$${String(r)}$${String(p)}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

interface StoredHash {
  readonly parameters: ScryptParameters;
  readonly salt: Buffer;
  readonly key: Buffer;
}

function parseStored(stored: string): StoredHash | undefined {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return undefined;
  }
  const [, n, r, p, salt, key] = parts as [string, string, string, string, string, string];
  const parameters = { N: Number(n), r: Number(r), p: Number(p) };
  if (
    !Object.values(parameters).every((value) => Number.isInteger(value) && value > 0) ||
    salt === '' ||
    key === ''
  ) {
    return undefined;
  }
  return { parameters, salt: Buffer.from(salt, 'base64url'), key: Buffer.from(key, 'base64url') };
}

/**
 * The hash that an unknown, deleted, or disabled user is "verified" against, so that the answer
 * takes as long as for a wrong password: a fixed salt and a key that no password gives.
 */
export const DUMMY_HASH = `scrypt$${String(SCRYPT_PARAMETERS.N)}$8$1$${Buffer.alloc(SALT_LENGTH, 7).toString('base64url')}$${Buffer.alloc(KEY_LENGTH, 0).toString('base64url')}`;

/**
 * Whether the password is the one the stored hash was made of. A stored value that is no hash
 * verifies nothing, after the same work as a wrong password.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseStored(stored) ?? parseStored(DUMMY_HASH);
  if (parsed === undefined) {
    return false;
  }
  const key = await derive(password, parsed.salt, parsed.parameters);
  return (
    key.length === parsed.key.length &&
    timingSafeEqual(key, parsed.key) &&
    stored !== DUMMY_HASH &&
    parseStored(stored) !== undefined
  );
}

/** Lower-case letters and digits that are not confused with one another on paper or a phone. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * A generated password an admin hands over: four groups of four characters of the alphabet above,
 * `xxxx-xxxx-xxxx-xxxx`, 19 characters within the policy and typeable on a phone.
 */
export function generatePassword(): string {
  const groups: string[] = [];
  for (let group = 0; group < 4; group++) {
    let text = '';
    for (let index = 0; index < 4; index++) {
      text += ALPHABET.charAt(randomInt(ALPHABET.length));
    }
    groups.push(text);
  }
  return groups.join('-');
}
