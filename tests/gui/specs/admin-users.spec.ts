// The administration of users (ADR-0016, iteration 20 workset 9; by e-mail address since ADR-0017):
// the admin opens "Users..." from the menu, makes a user with an address, not verified yet, and a
// typed password, raises its level, sets a generated password shown once and uses it as the user,
// who verifies the address with the mailed code, to create a model, ends the user's sessions (the token is refused
// after), deletes the user with the confirmation that names the model, which the admin owns then,
// and cleans up the grants; the admin's own row offers neither a password nor a delete (#561); an
// admin made for the test changes the own address, confirmed with the current password (ADR-0017),
// which ends the admin's session in another browser and leaves this one signed in;
// a user sees no "Users..." and is refused on the route. The users and models of the test are made
// and deleted by it.

import { expect, test, type APIRequestContext } from '../test.ts';

import { MUTATION_HEADERS, SIGNED_OUT, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, firstSignIn, firstSignInByApi } from '../mailpit.ts';

async function userIdOf(request: APIRequestContext, email: string): Promise<string> {
  const found = await request.get(`/api/users?query=${encodeURIComponent(email)}`);
  expect(found.status()).toBe(200);
  const { items } = (await found.json()) as { items: { id: string; email?: string }[] };
  const user = items.find((item) => item.email === email);
  if (user === undefined) {
    throw new Error(`No user ${email}`);
  }
  return user.id;
}

test('manages a user from new to deleted, with the takeover of the model it owned', async ({
  page,
  request,
  playwright,
}) => {
  const handle = `gui-managed-${Date.now().toString(36)}`;
  const email = `${handle}@${GUI_MAIL_DOMAIN}`;
  const name = `GUI ${handle}`;
  let userId: string | undefined;
  let modelId: string | undefined;
  await page.goto('/');
  await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
  await page.getByRole('menuitem', { name: 'Users...' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Users' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#/admin/users');
  // The admin's own row: the password is changed in the user menu, with the current one (#561).
  await expect(page.getByRole('row').filter({ hasText: '(you)' }).getByRole('button')).toHaveText([
    'Edit...',
    'Identities...',
    'End Sessions',
  ]);
  const row = page.getByRole('row').filter({ hasText: handle });
  try {
    // New User... with a typed password.
    await page.getByRole('button', { name: 'New User...' }).click();
    const create = page.getByRole('dialog', { name: 'New User' });
    await create.getByLabel('E-mail address').fill(email);
    await create.getByLabel('Name', { exact: true }).fill(name);
    await create.getByLabel('Level').selectOption('user');
    await create.getByLabel('Set a password now').check();
    await create.getByLabel('New password').fill('a first password 1234');
    await create.getByLabel('Must change the password at the first login').uncheck();
    await create.getByRole('button', { name: 'Create' }).click();
    await expect(create).toHaveCount(0);
    await expect(row.getByRole('rowheader')).toHaveText(email);
    await expect(row.getByRole('cell').nth(0)).toHaveText('Not yet');
    await expect(row.getByRole('cell').nth(2)).toHaveText('User');
    await expect(row.getByRole('cell').nth(3)).toHaveText('Yes');
    userId = await userIdOf(request, email);

    // Edit...: the level.
    await row.getByRole('button', { name: `Edit ${name}` }).click();
    const edit = page.getByRole('dialog', { name: 'Edit User' });
    await edit.getByLabel('Level').selectOption('model-admin');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toHaveCount(0);
    await expect(row.getByRole('cell').nth(2)).toHaveText('Model administrator');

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
      storageState: SIGNED_OUT,
    });
    // The first sign-in verifies the address with the mailed code (ADR-0017).
    const token = await firstSignInByApi(theirs, email, password);
    const created = await theirs.post('/api/models', {
      headers: { authorization: `Bearer ${token}` },
      data: { name: `Model of ${handle}` },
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
    await expect(confirm.getByRole('listitem')).toHaveText([`Model of ${handle}`]);
    await confirm.getByRole('button', { name: 'Yes' }).click();
    await expect(page.getByRole('status')).toHaveText(`The user ${name} is deleted.`);
    await expect(row).toHaveCount(0);
    userId = undefined;
    await page.getByLabel('Show deleted users').check();
    await expect(row.getByRole('cell').nth(3)).toContainText('Deleted');
    await expect(row.getByRole('button', { name: `Edit ${name}` })).toHaveCount(0);

    await page.getByRole('link', { name: 'Models' }).click();
    const model = page.getByRole('row').filter({ hasText: `Model of ${handle}` });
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

test('changes the own address of an admin with the current password, which signs in there after', async ({
  request,
  browser,
}) => {
  const handle = `gui-own-${Date.now().toString(36)}`;
  const email = `${handle}@${GUI_MAIL_DOMAIN}`;
  const moved = `${handle}-moved@${GUI_MAIL_DOMAIN}`;
  const password = 'a password for the gui admin';
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
      displayName: `GUI ${handle}`,
      level: 'admin',
      password,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  const context = await browser.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: SIGNED_OUT,
  });
  const elsewhere = await browser.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: SIGNED_OUT,
  });
  try {
    const theirs = await context.newPage();
    await theirs.goto('/#/admin/users');
    // The session begins with the mailed code: the current password is asked all the same.
    await firstSignIn(theirs, email, password);
    const menu = theirs.getByRole('button', { name: `Signed in as GUI ${handle}` });
    await expect(menu).toBeVisible();
    // The address is verified, so the password alone signs in elsewhere.
    const other = await elsewhere.newPage();
    await other.goto('/');
    await other.getByLabel('E-mail address').fill(email);
    await other.getByLabel('Password').fill(password);
    await other.getByRole('button', { name: 'Sign in' }).click();
    await expect(other.getByRole('button', { name: `Signed in as GUI ${handle}` })).toBeVisible();
    const own = theirs.getByRole('row').filter({ hasText: '(you)' });
    await own.getByRole('button', { name: `Edit GUI ${handle}` }).click();
    const edit = theirs.getByRole('dialog', { name: 'Edit User' });
    await expect(edit.getByLabel('Current password')).toHaveCount(0);
    await edit.getByLabel('E-mail address').fill(moved);
    await expect(edit).toContainText('Your other sessions end; you stay signed in here.');
    await edit.getByLabel('Current password').fill('not the password');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit.getByRole('alert')).toHaveText('The current password is wrong.');
    await edit.getByLabel('Current password').fill(password);
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toHaveCount(0);
    await expect(own.getByRole('rowheader')).toHaveText(`${moved} (you)`);
    await expect(own.getByRole('cell').nth(0)).toHaveText('Not yet');
    // This session goes on, also after a reload; the one elsewhere has ended.
    await theirs.reload();
    await expect(own.getByRole('rowheader')).toHaveText(`${moved} (you)`);
    await other.reload();
    await expect(other.getByRole('heading', { name: 'Sign in' })).toBeVisible();

    // The new address signs in, with the code that verifies it.
    await menu.click();
    await theirs.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
    await firstSignIn(theirs, moved, password);
    await expect(own.getByRole('cell').nth(0)).toHaveText('Yes');
  } finally {
    await elsewhere.close();
    await context.close();
    const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
});

test('hides the administration from a user and refuses the route', async ({ request, browser }) => {
  const handle = `gui-plain-${Date.now().toString(36)}`;
  const email = `${handle}@${GUI_MAIL_DOMAIN}`;
  const password = 'a password for the gui user';
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
      displayName: `GUI ${handle}`,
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
    storageState: SIGNED_OUT,
  });
  try {
    const theirs = await context.newPage();
    await theirs.goto('/#/admin/users');
    await firstSignIn(theirs, email, password);
    await expect(theirs.getByRole('alert')).toHaveText('Only an administrator may manage users.');
    await expect(theirs.getByRole('heading', { level: 2, name: 'Users' })).toBeVisible();
    await theirs.getByRole('button', { name: `Signed in as GUI ${handle}` }).click();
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
