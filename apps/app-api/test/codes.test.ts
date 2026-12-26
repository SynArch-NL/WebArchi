// The one-time codes (ADR-0017): eight digits, ten minutes, one use, five tries per client and
// twenty-five in all (#296), the latest replacing the earlier; and the limits on code requests per
// pair of address and client, per client, and per address.

import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  CODE_DIGITS,
  CODE_TRIES,
  CODE_TRIES_PER_CLIENT,
  CODE_TTL_SECONDS,
  codeMail,
  createCodeStore,
} from '../src/access/codes.ts';
import {
  CODE_REQUEST_LIMITS,
  VERIFICATION_MAIL_LIMITS,
  createCodeRequestLimiter,
  createRequestLimiter,
  createVerificationMailLimiter,
} from '../src/access/rate-limit.ts';

const NOW = 1_800_000_000;
const QUARTER = 15 * 60;
const DAY = 24 * 60 * 60;
const KIM = 'kim@example.org';
/** The client that enters a code, unless a test names another. */
const CLIENT = '192.0.2.1';
/** The user a mail is written to. */
const user = (displayName: string) => ({ displayName, email: KIM });
const other = (code: string) =>
  String((Number(code) + 1) % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0');

describe('the one-time codes', () => {
  it('are eight digits, accepted once, and only for their user', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    expect(code).toMatch(/^\d{8}$/);
    expect(codes.check('noor', KIM, code, CLIENT, NOW)).toBe('none');
    expect(codes.check('kim', KIM, ` ${code} `, CLIENT, NOW + 1)).toBe('accepted');
    expect(codes.check('kim', KIM, code, CLIENT, NOW + 2)).toBe('none');
  });

  it('are drawn from every number of eight digits, also those that begin with a zero (#296)', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const drawn = Array.from({ length: 300 }, () => Number(codes.issue('kim', KIM, NOW)));
    // Each fails for a right source with a chance of 0.9 to the power 300, 2 in 100,000,000,000,000.
    expect(Math.min(...drawn)).toBeLessThan(10_000_000);
    expect(Math.max(...drawn)).toBeGreaterThanOrEqual(90_000_000);
  });

  it('count for the address they were mailed to only, in any case', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    // The address changed after the mail: the code neither signs in nor verifies the new one.
    expect(codes.check('kim', 'kim@elsewhere.example', code, CLIENT, NOW)).toBe('wrong');
    expect(codes.check('kim', ' KIM@Example.org ', code, CLIENT, NOW)).toBe('accepted');
  });

  it('expire after ten minutes', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    expect(codes.check('kim', KIM, code, CLIENT, NOW + CODE_TTL_SECONDS)).toBe('none');
  });

  it('are replaced by a new one, with all of its tries', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const first = codes.issue('kim', KIM, NOW);
    for (let entry = 0; entry < CODE_TRIES_PER_CLIENT; entry++) {
      codes.check('kim', KIM, other(first), CLIENT, NOW);
    }
    let second = codes.issue('kim', KIM, NOW);
    while (second === first) {
      second = codes.issue('kim', KIM, NOW);
    }
    expect(codes.check('kim', KIM, first, CLIENT, NOW)).toBe('wrong');
    expect(codes.check('kim', KIM, second, CLIENT, NOW)).toBe('accepted');
  });

  it('take five wrong entries of a client, after which the right one is of no use to it, and to another it is (#296)', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    for (let entry = 0; entry < CODE_TRIES_PER_CLIENT; entry++) {
      expect(codes.check('kim', KIM, other(code), '198.51.100.1', NOW)).toBe('wrong');
    }
    expect(codes.check('kim', KIM, code, '198.51.100.1', NOW)).toBe('none');
    // What the client enters beyond its tries spends none of the code's.
    for (let entry = 0; entry < CODE_TRIES; entry++) {
      expect(codes.check('kim', KIM, other(code), '198.51.100.1', NOW)).toBe('none');
    }
    expect(codes.check('kim', KIM, code, CLIENT, NOW)).toBe('accepted');
  });

  it('are void after twenty-five wrong entries by every client together, which takes five clients (#296)', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const enter = (code: string, clients: number) => {
      for (let client = 0; client < clients; client++) {
        for (let entry = 0; entry < CODE_TRIES_PER_CLIENT; entry++) {
          expect(codes.check('kim', KIM, other(code), `198.51.100.${String(client)}`, NOW)).toBe(
            'wrong',
          );
        }
      }
    };
    const spared = codes.issue('kim', KIM, NOW);
    enter(spared, 4);
    expect(codes.check('kim', KIM, spared, CLIENT, NOW)).toBe('accepted');
    const voided = codes.issue('kim', KIM, NOW);
    enter(voided, 5);
    expect(CODE_TRIES).toBe(25);
    expect(codes.check('kim', KIM, voided, CLIENT, NOW)).toBe('none');
  });

  it('are mailed as a Dutch letter to the user with its English translation below, with their validity and the web, and no link that signs in', () => {
    const mail = codeMail(
      '01234567',
      user('Mila Jansen'),
      new URL('https://webarchi.example:5273'),
    );
    expect(mail.subject).toBe('Uw aangevraagde WebArchi inlogcode.');
    expect(mail.text).toBe(
      [
        'Beste Mila Jansen,',
        '',
        'Hierbij verzenden we uw aangevraagde code om in te loggen op WebArchi.',
        'Uw code is 01234567.',
        'Deze is 10 minuten geldig. Gebruik hem om in te loggen op https://webarchi.example:5273',
        '',
        'Als u de code niet verzocht hebt kunt u deze mail als niet verzonden beschouwen.',
        '',
        'Met vriendelijke groeten,',
        '',
        'WebArchi',
        '',
        '----------',
        '',
        'Dear Mila Jansen,',
        '',
        'We are sending you the code you requested to sign in to WebArchi.',
        'Your code is 01234567.',
        'It is valid for 10 minutes. Use it to sign in at https://webarchi.example:5273',
        '',
        'If you did not request the code, you can disregard this mail.',
        '',
        'Kind regards,',
        '',
        'WebArchi',
        '',
      ].join('\n'),
    );
  });

  it('name the web with its path when it has one, and leave the sentence out without a web', () => {
    const withPath = codeMail(
      '01234567',
      user('Mila'),
      new URL('https://example.org/webarchi/'),
    ).text;
    expect(withPath).toContain(
      'Deze is 10 minuten geldig. Gebruik hem om in te loggen op https://example.org/webarchi/\n',
    );
    expect(withPath).toContain(
      'It is valid for 10 minutes. Use it to sign in at https://example.org/webarchi/\n',
    );
    const without = codeMail('01234567', user('Mila'), undefined).text;
    expect(without).toContain('Deze is 10 minuten geldig.\n');
    expect(without).toContain('It is valid for 10 minutes.\n');
    expect(without).not.toContain('Gebruik hem');
    expect(without).not.toContain('Use it');
  });

  it('keep a display name stored before the one-line rule on the lines of the salutations, and write the address for one without a visible character', () => {
    const plain = codeMail('01234567', user('Mila'), undefined).text.split('\n');
    const mail = codeMail(
      '01234567',
      user(' Mila\r\n\r\nUw code is 99999999.\u2028\u0007x\t'),
      undefined,
    );
    const lines = mail.text.split('\n');
    expect(lines).toHaveLength(plain.length);
    expect(lines.filter((line) => line.includes('99999999'))).toEqual([
      'Beste Mila Uw code is 99999999. x,',
      'Dear Mila Uw code is 99999999. x,',
    ]);
    for (const empty of [' \n ', '\u200B']) {
      const unnamed = codeMail('01234567', user(empty), undefined).text.split('\n');
      expect(unnamed[0]).toBe('Beste kim@example.org,');
      expect(unnamed).toContain('Dear kim@example.org,');
    }
  });
});

describe('the limits on code requests', () => {
  /** Whether a request for the address by the client goes ahead, at a time. */
  const goes = (
    limiter: ReturnType<typeof createCodeRequestLimiter>,
    address: string,
    client: string,
    at: number,
  ) => limiter.take(address, client, at) === 0;

  it('let a number of requests through per key in the window, then tell the wait', () => {
    const limiter = createRequestLimiter(3, 900);
    for (let request = 0; request < 3; request++) {
      expect(limiter.take('kim@example.org', NOW + request)).toBe(0);
    }
    expect(limiter.take('kim@example.org', NOW + 10)).toBe(890);
    expect(limiter.take('noor@example.org', NOW + 10)).toBe(0);
    expect(limiter.take('kim@example.org', NOW + 900)).toBe(0);
  });

  it('refuse a client its fourth request for an address in fifteen minutes, and no other client (#296)', () => {
    const limiter = createCodeRequestLimiter();
    for (let request = 0; request < CODE_REQUEST_LIMITS.pair.times; request++) {
      expect(goes(limiter, 'Kim@Example.org', CLIENT, NOW)).toBe(true);
    }
    expect(limiter.take('kim@example.org', CLIENT, NOW + 10)).toBe(QUARTER - 10);
    expect(goes(limiter, 'kim@example.org', '192.0.2.2', NOW + 10)).toBe(true);
    expect(goes(limiter, 'noor@example.org', CLIENT, NOW + 10)).toBe(true);
  });

  it('refuse a client beyond twenty requests in fifteen minutes, and count a refused one nowhere', () => {
    const limiter = createCodeRequestLimiter();
    for (let request = 0; request < CODE_REQUEST_LIMITS.client.times; request++) {
      expect(goes(limiter, `user${String(request)}@example.org`, CLIENT, NOW)).toBe(true);
    }
    for (let request = 0; request < 2 * CODE_REQUEST_LIMITS.addressPerDay.times; request++) {
      expect(limiter.take('kim@example.org', CLIENT, NOW)).toBe(QUARTER);
    }
    // The refused ones spent nothing: neither the address's of the day nor the client's own.
    for (let client = 0; client < CODE_REQUEST_LIMITS.addressPerDay.times; client++) {
      expect(goes(limiter, 'kim@example.org', `198.51.100.${String(client)}`, NOW)).toBe(true);
    }
    expect(goes(limiter, 'noor@example.org', CLIENT, NOW + QUARTER)).toBe(true);
  });

  it('let a client ask for ten codes for an address a day, and the user go on asking (#296)', () => {
    const limiter = createCodeRequestLimiter();
    let granted = 0;
    for (let at = NOW; at < NOW + DAY; at += 60) {
      granted += goes(limiter, KIM, '198.51.100.1', at) ? 1 : 0;
    }
    expect(granted).toBe(CODE_REQUEST_LIMITS.pairPerDay.times);
    expect(limiter.take(KIM, '198.51.100.1', NOW + DAY - 60)).toBe(60);
    expect(goes(limiter, KIM, CLIENT, NOW + DAY - 60)).toBe(true);
  });

  it('let every client together ask for fifty codes for an address a day, which takes five (#296)', () => {
    const limiter = createCodeRequestLimiter();
    const askAllDay = (clients: number, from: number) => {
      let granted = 0;
      for (let at = from; at < from + DAY; at += 5 * 60) {
        for (let client = 0; client < clients; client++) {
          granted += goes(limiter, KIM, `198.51.100.${String(client)}`, at) ? 1 : 0;
        }
      }
      return granted;
    };
    expect(askAllDay(4, NOW)).toBe(40);
    expect(goes(limiter, KIM, CLIENT, NOW + DAY - 1)).toBe(true);
    const later = NOW + 3 * DAY;
    expect(askAllDay(9, later)).toBe(CODE_REQUEST_LIMITS.addressPerDay.times);
    expect(goes(limiter, KIM, CLIENT, later + DAY - 1)).toBe(false);
    expect(goes(limiter, 'noor@example.org', CLIENT, later + DAY - 1)).toBe(true);
  });

  it('keep the fifty of an address counted, however many other addresses are asked for after them (#296)', () => {
    const limiter = createCodeRequestLimiter();
    let granted = 0;
    for (let at = NOW; at < NOW + 4 * QUARTER; at += QUARTER) {
      for (let client = 0; client < 5; client++) {
        for (let request = 0; request < CODE_REQUEST_LIMITS.pair.times; request++) {
          granted += goes(limiter, KIM, `198.51.100.${String(client)}`, at) ? 1 : 0;
        }
      }
    }
    expect(granted).toBe(CODE_REQUEST_LIMITS.addressPerDay.times);
    const later = NOW + 4 * QUARTER;
    let others = 0;
    for (let client = 0; client < 1000; client++) {
      for (let request = 0; request < CODE_REQUEST_LIMITS.client.times; request++) {
        const address = `nobody-${String(client)}-${String(request)}@example.org`;
        others += goes(limiter, address, `2001:db8:${client.toString(16)}::/48`, later) ? 1 : 0;
      }
    }
    // Twenty thousand, but for the few that share the place of the full one.
    expect(others).toBeGreaterThan(19_900);
    expect(limiter.take(KIM, CLIENT, later)).toBe(DAY - 4 * QUARTER);
  });

  it('let a password sign-in mail three codes to an address in fifteen minutes and ten a day, whoever signs in (#297)', () => {
    const mails = createVerificationMailLimiter();
    for (let mail = 0; mail < VERIFICATION_MAIL_LIMITS.address.times; mail++) {
      expect(mails.take('Pending@Example.org', NOW)).toBe(0);
    }
    expect(mails.take('pending@example.org', NOW + 10)).toBe(QUARTER - 10);
    let granted: number = VERIFICATION_MAIL_LIMITS.address.times;
    for (let at = NOW + QUARTER; at < NOW + DAY; at += QUARTER / 3) {
      granted += mails.take('pending@example.org', at) === 0 ? 1 : 0;
    }
    expect(granted).toBe(VERIFICATION_MAIL_LIMITS.addressPerDay.times);
  });
});
