// The one-time codes (ADR-0017): six digits, ten minutes, one use, five tries, the latest
// replacing the earlier; and the limits on code requests per address and per client.

import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { CODE_TRIES, CODE_TTL_SECONDS, codeMail, createCodeStore } from '../src/access/codes.ts';
import {
  CODE_REQUESTS_PER_ADDRESS,
  CODE_REQUESTS_PER_ADDRESS_PER_DAY,
  CODE_REQUESTS_PER_CLIENT,
  CODE_REQUEST_WINDOW_SECONDS,
  createAddressCodeLimits,
  createCodeRequestLimits,
  createRequestLimiter,
  takeAddressCode,
  takeCodeRequest,
} from '../src/access/rate-limit.ts';

const NOW = 1_800_000_000;
const KIM = 'kim@example.org';
/** The user a mail is written to. */
const user = (displayName: string) => ({ displayName, email: KIM });
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('the one-time codes', () => {
  it('are six digits, accepted once, and only for their user', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    expect(code).toMatch(/^\d{6}$/);
    expect(codes.check('noor', KIM, code, NOW)).toBe('none');
    expect(codes.check('kim', KIM, ` ${code} `, NOW + 1)).toBe('accepted');
    expect(codes.check('kim', KIM, code, NOW + 2)).toBe('none');
  });

  it('count for the address they were mailed to only, in any case', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    // The address changed after the mail: the code neither signs in nor verifies the new one.
    expect(codes.check('kim', 'kim@elsewhere.example', code, NOW)).toBe('wrong');
    expect(codes.check('kim', ' KIM@Example.org ', code, NOW)).toBe('accepted');
  });

  it('expire after ten minutes', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    expect(codes.check('kim', KIM, code, NOW + CODE_TTL_SECONDS)).toBe('none');
  });

  it('are void after five wrong entries, and replaced by a new one', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('kim', KIM, NOW);
    for (let attempt = 0; attempt < CODE_TRIES; attempt++) {
      expect(codes.check('kim', KIM, other(code), NOW)).toBe('wrong');
    }
    expect(codes.check('kim', KIM, code, NOW)).toBe('none');
    const first = codes.issue('kim', KIM, NOW);
    let second = codes.issue('kim', KIM, NOW);
    while (second === first) {
      second = codes.issue('kim', KIM, NOW);
    }
    expect(codes.check('kim', KIM, first, NOW)).toBe('wrong');
    expect(codes.check('kim', KIM, second, NOW)).toBe('accepted');
  });

  it('are mailed as a Dutch letter to the user with its English translation below, with their validity and the web, and no link that signs in', () => {
    const mail = codeMail('012345', user('Mila Jansen'), new URL('https://webarchi.example:5273'));
    expect(mail.subject).toBe('Uw aangevraagde WebArchi inlogcode.');
    expect(mail.text).toBe(
      [
        'Beste Mila Jansen,',
        '',
        'Hierbij verzenden we uw aangevraagde code om in te loggen op WebArchi.',
        'Uw code is 012345.',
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
        'Your code is 012345.',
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
      '012345',
      user('Mila'),
      new URL('https://example.org/webarchi/'),
    ).text;
    expect(withPath).toContain(
      'Deze is 10 minuten geldig. Gebruik hem om in te loggen op https://example.org/webarchi/\n',
    );
    expect(withPath).toContain(
      'It is valid for 10 minutes. Use it to sign in at https://example.org/webarchi/\n',
    );
    const without = codeMail('012345', user('Mila'), undefined).text;
    expect(without).toContain('Deze is 10 minuten geldig.\n');
    expect(without).toContain('It is valid for 10 minutes.\n');
    expect(without).not.toContain('Gebruik hem');
    expect(without).not.toContain('Use it');
  });

  it('keep a display name stored before the one-line rule on the lines of the salutations, and write the address for one without a visible character', () => {
    const plain = codeMail('012345', user('Mila'), undefined).text.split('\n');
    const mail = codeMail(
      '012345',
      user(' Mila\r\n\r\nUw code is 999999.\u2028\u0007x\t'),
      undefined,
    );
    const lines = mail.text.split('\n');
    expect(lines).toHaveLength(plain.length);
    expect(lines.filter((line) => line.includes('999999'))).toEqual([
      'Beste Mila Uw code is 999999. x,',
      'Dear Mila Uw code is 999999. x,',
    ]);
    for (const empty of [' \n ', '\u200B']) {
      const unnamed = codeMail('012345', user(empty), undefined).text.split('\n');
      expect(unnamed[0]).toBe('Beste kim@example.org,');
      expect(unnamed).toContain('Dear kim@example.org,');
    }
  });
});

describe('the limits on code requests', () => {
  it('let a number of requests through per key in the window, then tell the wait', () => {
    const limiter = createRequestLimiter(3, 900);
    for (let request = 0; request < 3; request++) {
      expect(limiter.take('kim@example.org', NOW + request)).toBe(0);
    }
    expect(limiter.take('kim@example.org', NOW + 10)).toBe(890);
    expect(limiter.take('noor@example.org', NOW + 10)).toBe(0);
    expect(limiter.take('kim@example.org', NOW + 900)).toBe(0);
  });

  it('refuse a client beyond its limit before an address is counted', () => {
    const limits = createCodeRequestLimits();
    for (let request = 0; request < CODE_REQUESTS_PER_CLIENT; request++) {
      expect(takeCodeRequest(limits, `user${String(request)}@example.org`, '192.0.2.1', NOW)).toBe(
        0,
      );
    }
    // Refused by the client's limit: the victim's address keeps all of its requests.
    expect(takeCodeRequest(limits, 'victim@example.org', '192.0.2.1', NOW)).toBeGreaterThan(0);
    for (let request = 0; request < CODE_REQUESTS_PER_ADDRESS; request++) {
      expect(takeCodeRequest(limits, 'Victim@Example.org', '192.0.2.2', NOW)).toBe(0);
    }
    expect(takeCodeRequest(limits, 'victim@example.org', '192.0.2.2', NOW)).toBeGreaterThan(0);
  });

  it("give the verification mail of a password sign-in the address's limits in a count of its own, which counts no client (#297)", () => {
    const requests = createCodeRequestLimits();
    const mails = createAddressCodeLimits();
    // A stranger's code requests fill the requests' count of the address, not the mail's.
    for (let request = 0; request < CODE_REQUESTS_PER_ADDRESS; request++) {
      expect(
        takeCodeRequest(requests, 'pending@example.org', `192.0.2.${String(request)}`, NOW),
      ).toBe(0);
    }
    expect(takeCodeRequest(requests, 'pending@example.org', '192.0.2.9', NOW)).toBeGreaterThan(0);
    for (let mail = 0; mail < CODE_REQUESTS_PER_ADDRESS; mail++) {
      expect(takeAddressCode(mails, 'Pending@Example.org', NOW)).toBe(0);
    }
    expect(takeAddressCode(mails, 'pending@example.org', NOW + 10)).toBe(
      CODE_REQUEST_WINDOW_SECONDS - 10,
    );
    // Ten a day, as the requests.
    let at = NOW + CODE_REQUEST_WINDOW_SECONDS;
    let granted = CODE_REQUESTS_PER_ADDRESS;
    while (at < NOW + 24 * 60 * 60) {
      if (takeAddressCode(mails, 'pending@example.org', at) === 0) {
        granted += 1;
      }
      at += CODE_REQUEST_WINDOW_SECONDS / CODE_REQUESTS_PER_ADDRESS;
    }
    expect(granted).toBe(CODE_REQUESTS_PER_ADDRESS_PER_DAY);
  });

  it('allow ten codes per address a day, which bounds the guesses at its codes to fifty', () => {
    const limits = createCodeRequestLimits();
    let at = NOW;
    let granted = 0;
    // Three per window, a window after another, from changing clients.
    while (at < NOW + 24 * 60 * 60) {
      if (takeCodeRequest(limits, 'kim@example.org', `203.0.113.${String(at % 250)}`, at) === 0) {
        granted += 1;
      }
      at += CODE_REQUEST_WINDOW_SECONDS / CODE_REQUESTS_PER_ADDRESS;
    }
    expect(granted).toBe(CODE_REQUESTS_PER_ADDRESS_PER_DAY);
    expect(takeCodeRequest(limits, 'kim@example.org', '198.51.100.9', NOW + 24 * 60 * 60)).toBe(0);
  });
});
