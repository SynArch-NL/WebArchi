// The one-time codes of the smoke stack's Mailpit for the GUI tests (ADR-0017, iteration 20c): a
// user an admin made signs in for the first time with the code mailed to the address, which
// verifies it, as a person reads it from the mail. The same reading as scripts/lib/mailpit.mjs,
// whose default URL its unit test keeps equal to this one.

import { expect, type APIRequestContext, type Page } from '@playwright/test';

import { MUTATION_HEADERS } from './auth.ts';

/** Mailpit's API of the smoke stack (`WEBARCHI_SMOKE_MAILPIT_URL` points elsewhere). */
export const MAILPIT_URL = process.env.WEBARCHI_SMOKE_MAILPIT_URL ?? 'http://127.0.0.1:8026';

/** The domain of the GUI tests' addresses, which reach nobody (RFC 2606). */
export const GUI_MAIL_DOMAIN = 'webarchi-smoke.test';

interface MailpitSearch {
  readonly messages?: readonly { readonly ID: string; readonly Created: string }[];
}

/**
 * Waits for the newest mail to the address that came after `after` (milliseconds since the epoch,
 * with a second's allowance for the clocks) and answers its code.
 */
export async function codeFor(to: string, after: number, timeoutMs = 20_000): Promise<string> {
  const address = to.trim().toLowerCase();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const query = encodeURIComponent(`to:"${address}"`);
    // Each answer of Mailpit is waited for as long as an assertion of the suite waits (20 s), which
    // only bounds a Mailpit that does not answer.
    const search = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}&limit=10`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!search.ok) {
      throw new Error(`Mailpit's search answered HTTP ${String(search.status)}`);
    }
    const { messages = [] } = (await search.json()) as MailpitSearch;
    const newest = messages
      .filter((message) => Date.parse(message.Created) >= after - 1_000)
      .sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created))[0];
    if (newest !== undefined) {
      const message = await fetch(`${MAILPIT_URL}/api/v1/message/${newest.ID}`, {
        signal: AbortSignal.timeout(20_000),
      });
      const { Text: text } = (await message.json()) as { readonly Text?: string };
      // The line of the code alone, as scripts/lib/mailpit.mjs reads it.
      const code = /^Uw code is (\d{6})\.\r?$/m.exec(text ?? '')?.[1];
      if (code !== undefined) {
        return code;
      }
    }
    if (Date.now() > deadline) {
      throw new Error(`No code was mailed to ${address} within ${String(timeoutMs)} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * The first sign-in of a user an admin made, on the login screen: the password, then the code
 * step, because the address is not verified yet, with the code from the mail.
 */
export async function firstSignIn(page: Page, email: string, password: string): Promise<void> {
  const asked = Date.now();
  await page.getByLabel('E-mail address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await page.getByLabel('Code', { exact: true }).fill(await codeFor(email, asked));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * The first sign-in of a user an admin made through the API with the bearer form: the password
 * answers 403 EmailNotVerified, and the code from the mail signs in. Answers the token.
 */
export async function firstSignInByApi(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<string> {
  const asked = Date.now();
  const login = await request.post('/api/session', {
    headers: MUTATION_HEADERS,
    data: { email, password, bearer: true },
  });
  expect(login.status()).toBe(403);
  expect(((await login.json()) as { code?: string }).code).toBe('EmailNotVerified');
  const verified = await request.post('/api/session/code/verify', {
    headers: MUTATION_HEADERS,
    data: { email, code: await codeFor(email, asked), bearer: true },
  });
  expect(verified.status()).toBe(200);
  return ((await verified.json()) as { token: string }).token;
}
