// The administration of users (ADR-0016, iteration 20 workset 9): the admin opens "Users..." from
// the menu, makes a user with a typed password, raises its level, sets a generated password shown
// once and uses it as the user to create a model, ends the user's sessions (the token is refused
// after), deletes the user with the confirmation that names the model, which the admin owns then,
// and cleans up the grants; a user sees no "Users..." and is refused on the route. The users and
// models of the test are made and deleted by it.

import { expect, test, type APIRequestContext } from '@playwright/test';

import { MUTATION_HEADERS, WEB_URL } from '../auth.ts';

async function userIdOf(request: APIRequestContext, username: string): Promise<string> {
  const found = await request.get(`/api/users?query=${encodeURIComponent(username)}`);
  expect(found.status()).toBe(200);
  const { items } = (await found.json()) as { items: { id: string; username?: string }[] };
  const user = items.find((item) => item.username === username);
  if (user === undefined) {
    throw new Error(`No user ${username}`);
  }
  return user.id;
}

test('manages a user from new to deleted, with the takeover of the model it owned', async ({
  page,
  request,
  playwright,
}) => {
  const username = `gui-managed-${Date.now().toString(36)}`;
  const name = `GUI ${username}`;
  let userId: string | undefined;
  let modelId: string | undefined;
  await page.goto('/');
  await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
  await page.getByRole('menuitem', { name: 'Users...' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Users' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#/admin/users');
  const row = page.getByRole('row').filter({ hasText: username });
  try {
    // New User... with a typed password.
    await page.getByRole('button', { name: 'New User...' }).click();
    const create = page.getByRole('dialog', { name: 'New User' });
    await create.getByLabel('Username').fill(username);
    await create.getByLabel('Name', { exact: true }).fill(name);
    await create.getByLabel('Level').selectOption('user');
    await create.getByLabel('Set a password now').check();
    await create.getByLabel('New password').fill('a first password 1234');
    await create.getByLabel('Must change the password at the first login').uncheck();
    await create.getByRole('button', { name: 'Create' }).click();
    await expect(create).toHaveCount(0);
    await expect(row.getByRole('cell').nth(1)).toHaveText('User');
    await expect(row.getByRole('cell').nth(2)).toHaveText('Yes');
    userId = await userIdOf(request, username);

    // Edit...: the level.
    await row.getByRole('button', { name: `Edit ${name}` }).click();
    const edit = page.getByRole('dialog', { name: 'Edit User' });
    await edit.getByLabel('Level').selectOption('model-admin');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toHaveCount(0);
    await expect(row.getByRole('cell').nth(1)).toHaveText('Model administrator');

    // Set Password...: generated, shown once; the user signs in with it and creates a model.
    await row.getByRole('button', { name: `Set the password of ${name}` }).click();
    const set = page.getByRole('dialog', { name: 'Set Password' });
    await set.getByLabel('Must change the password at the first login').uncheck();
    await set.getByRole('button', { name: 'Set' }).click();
    const shown = page.getByRole('dialog', { name: `Password of ${name}` });
    const password = ((await shown.locator('output').textContent()) ?? '').trim();
    expect(password.length).toBeGreaterThanOrEqual(12);
    await shown.getByRole('button', { name: 'Close' }).click();
    await expect(shown).toHaveCount(0);

    // Without the admin's storage state, which the test's options would give the context.
    const theirs = await playwright.request.newContext({
      baseURL: WEB_URL,
      ignoreHTTPSErrors: true,
      storageState: { cookies: [], origins: [] },
    });
    const login = await theirs.post('/api/session', { data: { username, password, bearer: true } });
    expect(login.status()).toBe(200);
    const token = ((await login.json()) as { token: string }).token;
    const created = await theirs.post('/api/models', {
      headers: { authorization: `Bearer ${token}` },
      data: { name: `Model of ${username}` },
    });
    expect(created.status()).toBe(201);
    modelId = ((await created.json()) as { id: string }).id;

    // End Sessions: the token is refused after.
    await row.getByRole('button', { name: `End the sessions of ${name}` }).click();
    await expect(page.getByRole('status')).toHaveText(
      `The sessions of ${name} are ended; the user signs in again.`,
    );
    const ended = await theirs.get('/api/models', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(ended.status()).toBe(401);
    await theirs.dispose();

    // Delete: the confirmation names the model; the admin takes it over.
    await row.getByRole('button', { name: `Delete ${name}` }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete User' });
    await expect(confirm.getByRole('listitem')).toHaveText([`Model of ${username}`]);
    await confirm.getByRole('button', { name: 'Yes' }).click();
    await expect(page.getByRole('status')).toHaveText(`The user ${name} is deleted.`);
    await expect(row).toHaveCount(0);
    userId = undefined;
    await page.getByLabel('Show deleted users').check();
    await expect(row.getByRole('cell').nth(2)).toContainText('Deleted');
    await expect(row.getByRole('button', { name: `Edit ${name}` })).toHaveCount(0);

    await page.getByRole('link', { name: 'Models' }).click();
    const model = page.getByRole('row').filter({ hasText: `Model of ${username}` });
    await expect(model.getByRole('cell').nth(2)).toHaveText('Owner');
    const deleted = await request.delete(`/api/models/${modelId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
    modelId = undefined;

    // Clean Up Grants answers a count.
    await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
    await page.getByRole('menuitem', { name: 'Users...' }).click();
    await page.getByRole('button', { name: 'Clean Up Grants' }).click();
    await expect(page.getByRole('status')).toHaveText(/^Orphan grants removed: \d+\.$/u);
  } finally {
    if (modelId !== undefined) {
      await request.delete(`/api/models/${modelId}`, { headers: MUTATION_HEADERS });
    }
    if (userId !== undefined) {
      await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    }
  }
});

test('hides the administration from a user and refuses the route', async ({ request, browser }) => {
  const username = `gui-plain-${Date.now().toString(36)}`;
  const password = 'a password for the gui user';
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      username,
      displayName: `GUI ${username}`,
      level: 'user',
      password,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  const context = await browser.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const theirs = await context.newPage();
    await theirs.goto('/#/admin/users');
    await theirs.getByLabel('Username').fill(username);
    await theirs.getByLabel('Password').fill(password);
    await theirs.getByRole('button', { name: 'Sign in' }).click();
    await expect(theirs.getByRole('alert')).toHaveText('Only an administrator may manage users.');
    await expect(theirs.getByRole('heading', { level: 2, name: 'Users' })).toBeVisible();
    await theirs.getByRole('button', { name: `Signed in as GUI ${username}` }).click();
    const menu = theirs.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Users...' })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Change Password...' })).toBeVisible();
  } finally {
    await context.close();
    const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
});
