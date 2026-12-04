import { describe, expect, it } from 'vitest';

import {
  DUMMY_HASH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  checkPassword,
  generatePassword,
  hashPassword,
  verifyPassword,
} from '../src/access/password.ts';

describe('the password policy', () => {
  it('takes 12 to 128 characters, counted in code points, and nothing else', () => {
    expect(checkPassword('correct horse battery')).toBeUndefined();
    expect(checkPassword('a'.repeat(PASSWORD_MIN_LENGTH))).toBeUndefined();
    expect(checkPassword('a'.repeat(PASSWORD_MIN_LENGTH - 1))).toBe('TooShort');
    expect(checkPassword('\u{1F600}'.repeat(PASSWORD_MIN_LENGTH))).toBeUndefined();
    expect(checkPassword('a'.repeat(PASSWORD_MAX_LENGTH))).toBeUndefined();
    expect(checkPassword('a'.repeat(PASSWORD_MAX_LENGTH + 1))).toBe('TooLong');
  });

  it('refuses the username as the password, in any case', () => {
    expect(checkPassword('Administrator', 'administrator')).toBe('EqualsLogin');
    expect(checkPassword('Kim@Example.org', 'kim@example.org', undefined)).toBe('EqualsLogin');
    expect(checkPassword('a long enough password', undefined)).toBeUndefined();
    expect(checkPassword('Administrator!', 'administrator')).toBeUndefined();
  });
});

describe('scrypt hashes', () => {
  it('verify the password they were made of, and no other', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(stored).toMatch(/^scrypt\$131072\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(await verifyPassword('correct horse battery stapler', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  }, 30_000);

  it('salt every hash, and compare Unicode in one normal form', async () => {
    const first = await hashPassword('Ångström passphrase');
    const second = await hashPassword('Ångström passphrase');
    expect(first).not.toBe(second);
    expect(await verifyPassword('Ångström passphrase', first)).toBe(true);
  }, 30_000);

  it('verify nothing against the dummy hash or a stored value that is no hash, after the same work', async () => {
    expect(await verifyPassword('anything at all here', DUMMY_HASH)).toBe(false);
    expect(await verifyPassword('anything at all here', 'plain-text')).toBe(false);
    expect(await verifyPassword('anything at all here', 'scrypt$x$8$1$c2FsdA$aGFzaA')).toBe(false);
  }, 30_000);
});

describe('generated passwords', () => {
  it('are four groups of four typeable characters, within the policy, and differ', () => {
    const passwords = new Set(Array.from({ length: 20 }, generatePassword));
    expect(passwords.size).toBe(20);
    for (const password of passwords) {
      expect(password).toMatch(
        /^[abcdefghjkmnpqrstuvwxyz23456789]{4}(-[abcdefghjkmnpqrstuvwxyz23456789]{4}){3}$/,
      );
      expect(checkPassword(password)).toBeUndefined();
    }
  });
});
