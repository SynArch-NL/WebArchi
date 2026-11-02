// The access to models in the library (ADR-0016, iteration 20 workset 8a): the admin owns the
// models they import and gives, changes, and takes a user's role in the "Access..." dialog, where
// the last owner is kept; a model another user created shows without a grant, and "Give Myself
// Access" makes it readable. The users and models of the test are made and deleted by it.

import { expect, test, type APIRequestContext } from '@playwright/test';

import { MUTATION_HEADERS, SMOKE_ADMIN, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, firstSignInByApi } from '../mailpit.ts';
import { deleteModel, importArchisurance } from '../support.ts';

const PASSWORD = 'a password for the gui user';

const ADMIN_ROW = `Administrator (${SMOKE_ADMIN.email})`;

/** The address of a user the test makes, by its name. */
const emailOf = (name: string) => `${name}@${GUI_MAIL_DOMAIN}`;

async function createUser(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email: emailOf(name),
      displayName: `GUI ${name}`,
      level: 'user',
      password: PASSWORD,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { user: { id: string } }).user.id;
}

async function deleteUser(request: APIRequestContext, userId: string): Promise<void> {
  const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
  expect(deleted.status()).toBe(204);
}

test('gives, changes, and takes a role in the Access dialog, and keeps the last owner', async ({
  page,
  request,
}) => {
  const name = `gui-grant-${Date.now().toString(36)}`;
  const userId = await createUser(request, name);
  const modelId = await importArchisurance(request);
  try {
    await page.goto('/');
    const row = page
      .getByRole('row')
      .filter({ has: page.locator(`a[href="#/models/${modelId}"]`) });
    await expect(row.getByRole('cell').nth(2)).toHaveText('Owner');
    await row.getByRole('button', { name: 'Access to Archisurance' }).click();
    const dialog = page.getByRole('dialog', { name: 'Access to Archisurance' });
    await expect(dialog.getByRole('rowheader')).toHaveText([ADMIN_ROW]);

    await dialog.getByLabel('Find a user').fill(name);
    await dialog.getByRole('option', { name: `Choose GUI ${name}` }).click();
    await dialog
      .getByRole('combobox', { name: `Give GUI ${name} the role` })
      .selectOption('editor');
    await dialog.getByRole('button', { name: 'Give' }).click();
    await expect(dialog.getByRole('rowheader')).toHaveText([
      ADMIN_ROW,
      `GUI ${name} (${emailOf(name)})`,
    ]);
    await expect(dialog.getByRole('combobox', { name: `Role of GUI ${name}` })).toHaveValue(
      'editor',
    );

    await dialog.getByRole('combobox', { name: `Role of GUI ${name}` }).selectOption('reader');
    await expect(dialog.getByRole('combobox', { name: `Role of GUI ${name}` })).toHaveValue(
      'reader',
    );
    // The last owner stays one.
    await dialog.getByRole('button', { name: 'Remove the access of Administrator' }).click();
    await expect(dialog.getByRole('alert')).toContainText('The model keeps its last owner');
    await expect(dialog.getByRole('rowheader')).toHaveCount(2);

    await dialog.getByRole('button', { name: `Remove the access of GUI ${name}` }).click();
    await expect(dialog.getByRole('rowheader')).toHaveText([ADMIN_ROW]);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
  } finally {
    await deleteModel(request, modelId);
    await deleteUser(request, userId);
  }
});

test('shows a model of another user without a grant, and Give Myself Access makes it readable', async ({
  page,
  request,
  playwright,
}) => {
  const name = `gui-owner-${Date.now().toString(36)}`;
  const userId = await createUser(request, name);
  // The user's own session, with the bearer form, creates a model the admin holds no grant on. The
  // context starts without the admin's storage state, which the test's options would give it: a
  // login that carried the admin's cookie would be a cookie mutation without the web's origin.
  const theirs = await playwright.request.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: { cookies: [], origins: [] },
  });
  // The first sign-in verifies the address with the mailed code (ADR-0017).
  const token = await firstSignInByApi(theirs, emailOf(name), PASSWORD);
  const created = await theirs.post('/api/models', {
    headers: { authorization: `Bearer ${token}` },
    data: { name: `Model of ${name}` },
  });
  expect(created.status()).toBe(201);
  const modelId = ((await created.json()) as { id: string }).id;
  try {
    await page.goto('/');
    const row = page.getByRole('row').filter({ hasText: `Model of ${name}` });
    await expect(row.getByRole('cell').nth(2)).toHaveText('No access');
    await expect(row.getByRole('link', { name: `Open Model of ${name}` })).toHaveCount(0);
    await row.getByRole('button', { name: `Give myself access to Model of ${name}` }).click();
    await expect(row.getByRole('cell').nth(2)).toHaveText('Reader');
    await expect(row.getByRole('link', { name: `Open Model of ${name}` })).toBeVisible();
    await expect(row.getByRole('button', { name: `Delete Model of ${name}` })).toHaveCount(0);
    // The grant is visible to the owner too.
    await row.getByRole('button', { name: `Access to Model of ${name}` }).click();
    const dialog = page.getByRole('dialog', { name: `Access to Model of ${name}` });
    await expect(dialog.getByRole('rowheader')).toHaveText([
      ADMIN_ROW,
      `GUI ${name} (${emailOf(name)})`,
    ]);
    await dialog.getByRole('button', { name: 'Close' }).click();
  } finally {
    const deleted = await theirs.delete(`/api/models/${modelId}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect([204, 404]).toContain(deleted.status());
    await theirs.dispose();
    await deleteUser(request, userId);
  }
});
