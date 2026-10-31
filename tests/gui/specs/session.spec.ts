// The session (ADR-0016, iteration 20 workset 7): the login in place of the screens with the link
// to a model kept, a wrong password told, the user in the header, signing out, and the forced
// change of a given password. These tests start without the storage state of the others.

import { expect, test } from '@playwright/test';

import { ADMIN_STORAGE_STATE, MUTATION_HEADERS, SMOKE_ADMIN, WEB_URL } from '../auth.ts';
import { DEMO_MODEL } from '../support.ts';

test.use({ storageState: { cookies: [], origins: [] } });

test('shows the login without a session, keeps the link to a model, and signs out again', async ({
  page,
}) => {
  await page.goto(`/#/models/${DEMO_MODEL}`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Username').fill(SMOKE_ADMIN.username);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('The username or the password is wrong.');

  await page.getByLabel('Password').fill(SMOKE_ADMIN.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe(`#/models/${DEMO_MODEL}`);

  await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
  await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  // The cookie is gone: a reload stays at the login, with the route still kept.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe(`#/models/${DEMO_MODEL}`);
});

test('makes a user change a given password before anything else', async ({ page, playwright }) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const username = `gui-fresh-${Date.now().toString(36)}`;
  const created = await admin.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      username,
      displayName: 'Fresh user',
      level: 'user',
      password: 'a first password 1234',
      mustChangePassword: true,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  try {
    await page.goto('/');
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill('a first password 1234');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Change Password' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(
      'Your password must be changed before you continue.',
    );
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Models' })).toHaveCount(0);

    await page.getByLabel('Current password').fill('a first password 1234');
    await page.getByLabel('New password', { exact: true }).fill('a brand new password 1');
    await page.getByLabel('Repeat the new password').fill('a brand new password 1');
    await page.getByRole('button', { name: 'Change' }).click();
    await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Signed in as Fresh user' })).toBeVisible();
  } finally {
    const deleted = await admin.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
    await admin.dispose();
  }
});
