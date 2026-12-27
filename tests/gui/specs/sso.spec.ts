// Single sign-on through the smoke stack's mock provider (iteration 20b, workset O4): the button
// on the login screen sends the browser to the provider at another host name than the web
// (127.0.0.1 against localhost), so the callback is cross-site as it is in life; a linked user
// lands on the route it asked for, with the session that says so in its menu; an account that no
// user holds is kept for the admin, who links it to a user or makes a new user from it, verified
// as the claim gave it, after which the account signs in; an admin who links one to their own
// account confirms it with the current password (ADR-0017). These tests start without the storage
// state of the others; the admin acts through a second context with it.

import { expect, test, type APIRequestContext, type Page } from '../test.ts';

import { ADMIN_STORAGE_STATE, MUTATION_HEADERS, SIGNED_OUT, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, firstSignIn } from '../mailpit.ts';
import { DEMO_MODEL } from '../support.ts';

/** The smoke stack's mock provider, as `scripts/lib/app-api-secrets.mjs` and the compose file name it. */
const PROVIDER = 'Mock provider';
const ISSUER = 'http://127.0.0.1:3012';

test.use({ storageState: SIGNED_OUT });

/**
 * The sign-in through the provider as a user does it: the button, the provider's form with the
 * subject and the claims to assert, and the return to the web.
 */
async function signInThroughProvider(
  page: Page,
  subject: string,
  claims: { readonly email?: string; readonly name?: string; readonly verified?: boolean } = {},
): Promise<void> {
  await page.getByRole('link', { name: `Sign in with ${PROVIDER}` }).click();
  await expect(page.getByRole('heading', { name: PROVIDER })).toBeVisible();
  // Another host name than the web's: the callback is a cross-site navigation.
  expect(new URL(page.url()).origin).toBe(ISSUER);
  await page.getByLabel('Subject').fill(subject);
  if (claims.email !== undefined) {
    await page.getByLabel('E-mail', { exact: true }).fill(claims.email);
  }
  if (claims.name !== undefined) {
    await page.getByLabel('Name').fill(claims.name);
  }
  if (claims.verified === true) {
    await page.getByLabel('E-mail verified').check();
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function userIdOf(admin: APIRequestContext, email: string): Promise<string | undefined> {
  const found = await admin.get(`/api/users?query=${encodeURIComponent(email)}`);
  expect(found.status()).toBe(200);
  const { items } = (await found.json()) as { items: { id: string; email?: string }[] };
  return items.find((item) => item.email === email)?.id;
}

async function deleteUser(admin: APIRequestContext, userId: string | undefined): Promise<void> {
  if (userId !== undefined) {
    const deleted = await admin.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
}

test('signs a linked user in through the provider, cross-site, on the route it asked for', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const stamp = Date.now().toString(36);
  const email = `gui-sso-${stamp}@${GUI_MAIL_DOMAIN}`;
  const subject = `gui-sso-${stamp}`;
  const created = await admin.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: { email, displayName: 'SSO user', level: 'user' },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  try {
    const linked = await admin.post(`/api/users/${userId}/identities`, {
      headers: MUTATION_HEADERS,
      data: { issuer: ISSUER, subject },
    });
    expect(linked.status()).toBe(201);
    // A reader of the demo model, so that the route it asked for opens.
    const granted = await admin.put(`/api/models/${DEMO_MODEL}/access/${userId}`, {
      headers: MUTATION_HEADERS,
      data: { role: 'reader' },
    });
    expect(granted.status()).toBe(200);

    await page.goto(`/#/models/${DEMO_MODEL}`);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await signInThroughProvider(page, subject, { email });
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#/models/${DEMO_MODEL}`);

    // The menu says so, and offers no password to set: an admin sets one (the plan's 10.3).
    await page.getByRole('button', { name: 'Signed in as SSO user' }).click();
    await expect(
      page.getByRole('menuitem', { name: `Signed in through ${PROVIDER}` }),
    ).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Set Password...' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  } finally {
    await deleteUser(admin, userId);
    await admin.dispose();
  }
});

test('keeps an account that no user holds for the admin, who links it to a user, who then signs in', async ({
  page,
  browser,
  playwright,
}) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const stamp = Date.now().toString(36);
  const email = `gui-unlinked-${stamp}@${GUI_MAIL_DOMAIN}`;
  const subject = `gui-unlinked-${stamp}`;
  const created = await admin.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: { email, displayName: `Linked ${stamp}`, level: 'user' },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  const adminContext = await browser.newContext({
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  try {
    await page.goto('/');
    await signInThroughProvider(page, subject, { email, name: 'Unlinked' });
    await expect(page.getByRole('alert')).toHaveText(
      `Your ${PROVIDER} account is not linked to a user here yet. An administrator can link it: your attempt is in their list.`,
    );
    expect(new URL(page.url()).hash).toBe('#/');

    const adminPage = await adminContext.newPage();
    await adminPage.goto('/#/admin/users');
    const attempts = adminPage.getByRole('region', { name: 'Sign-in attempts' });
    const row = attempts.getByRole('row').filter({ hasText: subject });
    await expect(row).toContainText(`${email} (not verified)`);
    await expect(row).toContainText('Unlinked');
    await row.getByRole('button', { name: `Link ${subject} to a user` }).click();
    const dialog = adminPage.getByRole('dialog', { name: 'Link to User' });
    await dialog.getByLabel('User').selectOption(userId);
    await dialog.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(adminPage.getByText(`${subject} is linked to Linked ${stamp}.`)).toBeVisible();
    await expect(row).toHaveCount(0);
    await adminPage.getByRole('button', { name: `Identities of Linked ${stamp}` }).click();
    await expect(
      adminPage.getByRole('dialog', { name: `Identities of Linked ${stamp}` }),
    ).toContainText(subject);

    // The account signs the user in now.
    await signInThroughProvider(page, subject, { email });
    await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
    await expect(page.getByRole('button', { name: `Signed in as Linked ${stamp}` })).toBeVisible();
  } finally {
    await adminContext.close();
    await deleteUser(admin, userId);
    await admin.dispose();
  }
});

test('links an account to the own user of an admin with the current password, who then signs in with it', async ({
  page,
  browser,
  playwright,
}) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const stamp = Date.now().toString(36);
  const email = `gui-sso-own-${stamp}@${GUI_MAIL_DOMAIN}`;
  const subject = `gui-sso-own-${stamp}`;
  const password = 'a password for the gui admin';
  const created = await admin.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
      displayName: `Own ${stamp}`,
      level: 'admin',
      password,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  const ownContext = await browser.newContext({
    baseURL: WEB_URL,
    storageState: SIGNED_OUT,
    ignoreHTTPSErrors: true,
  });
  try {
    await page.goto('/');
    await signInThroughProvider(page, subject, { email });
    await expect(page.getByRole('alert')).toContainText('is not linked to a user here yet');

    const own = await ownContext.newPage();
    await own.goto('/#/admin/users');
    await firstSignIn(own, email, password);
    const attempts = own.getByRole('region', { name: 'Sign-in attempts' });
    await attempts.getByRole('button', { name: `Link ${subject} to a user` }).click();
    const dialog = own.getByRole('dialog', { name: 'Link to User' });
    await dialog.getByLabel('User').selectOption(userId);
    await dialog.getByLabel('Current password').fill('not the password');
    await dialog.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText('The current password is wrong.');
    await dialog.getByLabel('Current password').fill(password);
    await dialog.getByRole('button', { name: 'Link', exact: true }).click();
    await expect(own.getByText(`${subject} is linked to Own ${stamp}.`)).toBeVisible();

    await signInThroughProvider(page, subject, { email });
    await expect(page.getByRole('button', { name: `Signed in as Own ${stamp}` })).toBeVisible();
  } finally {
    await ownContext.close();
    await deleteUser(admin, userId);
    await admin.dispose();
  }
});

test('makes a user from an attempt, with the address verified as the claim says, who then signs in', async ({
  page,
  browser,
  playwright,
}) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const stamp = Date.now().toString(36);
  const email = `gui-attempt-${stamp}@${GUI_MAIL_DOMAIN}`;
  const subject = `gui-attempt-${stamp}`;
  const name = `Attempt ${stamp}`;
  const adminContext = await browser.newContext({
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  try {
    await page.goto('/');
    await signInThroughProvider(page, subject, { email, name, verified: true });
    await expect(page.getByRole('alert')).toContainText('is not linked to a user here yet');

    const adminPage = await adminContext.newPage();
    await adminPage.goto('/#/admin/users');
    const attempts = adminPage.getByRole('region', { name: 'Sign-in attempts' });
    const attempt = attempts.getByRole('row').filter({ hasText: subject });
    await expect(attempt).toContainText(`${email} (verified)`);
    await attempt.getByRole('button', { name: `New user from ${subject}` }).click();
    const dialog = adminPage.getByRole('dialog', { name: 'New User from Attempt' });
    await expect(dialog.getByLabel('E-mail address')).toHaveValue(email);
    await expect(dialog.getByLabel('Name')).toHaveValue(name);
    await expect(dialog).toContainText(
      'the e-mail address counts as verified when it is the one the token named: yes',
    );
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(attempt).toHaveCount(0);
    const user = adminPage
      .getByRole('region', { name: 'Users' })
      .getByRole('row')
      .filter({ hasText: email });
    await expect(user.getByRole('cell').first()).toHaveText('Yes');

    await signInThroughProvider(page, subject, { email });
    await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
    await expect(page.getByRole('button', { name: `Signed in as ${name}` })).toBeVisible();
  } finally {
    await adminContext.close();
    await deleteUser(admin, await userIdOf(admin, email));
    await admin.dispose();
  }
});
