import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { SMOKE_MAIL_DOMAIN } from './app-api-secrets.mjs';
import { codeFor, codeIn, mailMark, mailsTo } from './mailpit.mjs';

const DEFAULT_URL = 'http://127.0.0.1:8026';

describe("the smoke stack's Mailpit (ADR-0017)", () => {
  it('reads the code of a mail as the app-api writes it', () => {
    expect(
      codeIn(
        'Beste Role User,\n\nHierbij verzenden we uw aangevraagde code om in te loggen op WebArchi.\nUw code is 01234567.\nDeze is 10 minuten geldig.\n\n----------\n\nDear Role User,\n\nYour code is 01234567.\nIt is valid for 10 minutes.',
      ),
    ).toBe('01234567');
    expect(codeIn('no code here')).toBeUndefined();
    expect(codeIn('Uw code is 012345.')).toBeUndefined();
    // The line of the code alone, with either line ending: a display name that holds such a
    // sentence stands in the salutation and is not taken for the code.
    expect(
      codeIn(
        'Beste Uw code is 99999999.,\r\n\r\nUw code is 01234567.\r\nDeze is 10 minuten geldig.',
      ),
    ).toBe('01234567');
    expect(codeIn('Beste code is 99999999,\n\nUw code is 01234567.\n')).toBe('01234567');
    expect(codeIn('Beste Mila,\n\nYour code is 01234567.\n')).toBeUndefined();
  });

  it("answers the code of the newest mail to the address after the time given, through Mailpit's API", async () => {
    const now = Date.now();
    /** @type {string[]} */
    const calls = [];
    const fake = (/** @type {string} */ url) => {
      calls.push(url);
      if (url.includes('/api/v1/search')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              messages: [
                { ID: 'old', Created: new Date(now - 60_000).toISOString() },
                { ID: 'new', Created: new Date(now + 100).toISOString() },
              ],
            }),
          ),
        );
      }
      const id = url.split('/').pop();
      return Promise.resolve(
        new Response(
          JSON.stringify({
            Text: `Uw code is ${id === 'new' ? '87654321' : '11111111'}.`,
          }),
        ),
      );
    };
    expect(
      await codeFor({
        to: 'Role@Example.org',
        after: now,
        fetch: /** @type {typeof fetch} */ (fake),
      }),
    ).toBe('87654321');
    expect(decodeURIComponent(calls[0] ?? '')).toContain('to:"role@example.org"');
  });

  it('lists the mails to an address after the time given, newest first, and none before it', async () => {
    const now = Date.now();
    const fake = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            messages: [
              { ID: 'before', Created: new Date(now - 60_000).toISOString() },
              { ID: 'first', Created: new Date(now + 100).toISOString() },
              { ID: 'second', Created: new Date(now + 200).toISOString() },
            ],
          }),
        ),
      );
    const mails = await mailsTo({ to: 'nobody@example.org', after: now, fetch: fake });
    expect(mails.map((mail) => mail.ID)).toEqual(['second', 'first']);
  });

  it('waits for a mail that came after a mark, also when an older one is still within the allowance', async () => {
    const now = Date.now();
    const messages = [{ ID: 'used', Created: new Date(now - 300).toISOString() }];
    let searches = 0;
    const fake = (/** @type {string} */ url) => {
      if (url.includes('/api/v1/search')) {
        searches += 1;
        // The requested code arrives after the answer: from the third search on.
        if (searches === 3) {
          messages.push({ ID: 'fresh', Created: new Date(now + 50).toISOString() });
        }
        return Promise.resolve(new Response(JSON.stringify({ messages })));
      }
      const id = url.split('/').pop();
      return Promise.resolve(
        new Response(
          JSON.stringify({
            Text: `Uw code is ${id === 'fresh' ? '22222222' : '11111111'}.`,
          }),
        ),
      );
    };
    const before = await mailMark({
      to: 'user@example.org',
      fetch: /** @type {typeof fetch} */ (fake),
    });
    expect(before).toEqual(['used']);
    expect(
      await codeFor({
        to: 'user@example.org',
        after: now,
        except: before,
        fetch: /** @type {typeof fetch} */ (fake),
      }),
    ).toBe('22222222');
  });

  it("reads the same Mailpit as the GUI tests, with the smoke stack's domain (tests/gui/mailpit.ts)", () => {
    const own = readFileSync(new URL('./mailpit.mjs', import.meta.url), 'utf8');
    const gui = readFileSync(new URL('../../tests/gui/mailpit.ts', import.meta.url), 'utf8');
    const compose = readFileSync(
      new URL('../../infra/docker/docker-compose.test.yml', import.meta.url),
      'utf8',
    );
    expect(own).toContain(`process.env.WEBARCHI_SMOKE_MAILPIT_URL ?? '${DEFAULT_URL}'`);
    expect(gui).toContain(`process.env.WEBARCHI_SMOKE_MAILPIT_URL ?? '${DEFAULT_URL}'`);
    expect(gui).toContain(`GUI_MAIL_DOMAIN = '${SMOKE_MAIL_DOMAIN}'`);
    expect(compose).toContain(`127.0.0.1:${new URL(DEFAULT_URL).port}:8025`);
  });

  it("reads the code as the other readers do: the code's own line (tests/gui/mailpit.ts, the app-api's mail-codes.ts)", () => {
    const reader = String.raw`/^Uw code is (\d{8})\.\r?$/m.exec(`;
    for (const file of [
      './mailpit.mjs',
      '../../tests/gui/mailpit.ts',
      '../../apps/app-api/test/mail-codes.ts',
    ]) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8'), file).toContain(reader);
    }
  });
});
