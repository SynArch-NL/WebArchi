// Access, the account, and the administration in the touch shell (#178, touch-shell-plan §2.7), in
// the projects of a phone, a tablet, and a PC with touch:
// - a made user signs in on the one sign-in screen of both shells, with the mailed code that
//   verifies the address and the forced change of the given password; changes the password from
//   `⋯`; signs out from `⋯`; and signs in again with the new password;
// - the admin shares a copy of Archisurance with a made user from the model's `⋯` in the library;
// - an admin made for the test changes the own address by Edit… in the own row's `⋯`, confirmed
//   with the current password (ADR-0017);
// - the admin opens Users… from `⋯`, whose own row offers neither a password nor a delete (#561),
//   creates a user with `+`, and changes its level from the user's `⋯`;
// - a picker with what was typed in it stays while the app-api does not answer (#580).
// The users and the copy are made and deleted by the tests.

import { expect, test, type APIRequestContext, type Page } from '../test.ts';

import { ADMIN_STORAGE_STATE, MUTATION_HEADERS, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, codeFor, firstSignIn } from '../mailpit.ts';
import {
  DEMO_MODEL,
  deleteModel,
  importArchisurance,
  returnAfterAMinute,
  stopAnswering,
} from '../support.ts';

/** The action of a menu, which a phone shows as a sheet. */
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

/** Chooses an entry of the bar's `⋯`. */
async function more(page: Page, name: string) {
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await menuItem(page, name).tap();
}

/** Makes a user by the admin's API, and answers its ID. */
async function createUser(
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<string> {
  const created = await request.post('/api/users', { headers: MUTATION_HEADERS, data });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { user: { id: string } }).user.id;
}

/** A user by its address, as the admin's API lists it. */
async function userOf(
  request: APIRequestContext,
  email: string,
): Promise<{ id: string; level?: string } | undefined> {
  const listed = await request.get('/api/users');
  const users = (
    (await listed.json()) as { items: { id: string; email?: string; level?: string }[] }
  ).items;
  return users.find((user) => user.email === email);
}

async function deleteUser(request: APIRequestContext, userId: string): Promise<void> {
  const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
  expect(deleted.status()).toBe(204);
}

test.beforeEach(async ({ page }) => {
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
});

/**
 * A part of a name that no other run of these tests shares: the three touch projects run them at
 * the same time (#234), and an address is unique among the users.
 */
function unique(): string {
  return `${Date.now().toString(36)}-${test.info().project.name}`;
}

test.describe('without a session', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('signs a user in with the code and the forced change, changes the password, and signs out', async ({
    page,
    playwright,
  }) => {
    const admin = await playwright.request.newContext({
      baseURL: WEB_URL,
      storageState: ADMIN_STORAGE_STATE,
      ignoreHTTPSErrors: true,
    });
    const email = `gui-touch-${unique()}@${GUI_MAIL_DOMAIN}`;
    const userId = await createUser(admin, {
      email,
      displayName: 'Touch user',
      level: 'user',
      password: 'a first password 1234',
      mustChangePassword: true,
    });
    try {
      await page.goto('/');
      const asked = Date.now();
      await page.getByLabel('E-mail address').fill(email);
      await page.getByLabel('Password').fill('a first password 1234');
      await page.getByRole('button', { name: 'Sign in' }).tap();
      await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
      await page.getByLabel('Code', { exact: true }).fill(await codeFor(email, asked));
      await page.getByRole('button', { name: 'Sign in' }).tap();

      // The forced change of the given password, before either shell.
      await expect(page.getByRole('heading', { name: 'Change Password' })).toBeVisible();
      await page.getByLabel('New password', { exact: true }).fill('a second password 1234');
      await page.getByLabel('Repeat the new password').fill('a second password 1234');
      await page.getByRole('button', { name: 'Change' }).tap();
      await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();

      // Change Password… in `⋯`, under the user's name.
      await page.getByRole('button', { name: 'More', exact: true }).tap();
      await expect(page.getByRole('group', { name: 'Signed in as Touch user' })).toBeVisible();
      await expect(menuItem(page, 'Users…')).toHaveCount(0);
      await menuItem(page, 'Change Password…').tap();
      const change = page.getByRole('dialog', { name: 'Change Password' });
      // The user has a password now, which a voluntary change asks for.
      await change.getByLabel('Current password').fill('a second password 1234');
      await change.getByLabel('New password', { exact: true }).fill('a third password 1234');
      await change.getByLabel('Repeat the new password').fill('a third password 1234');
      await change.getByRole('button', { name: 'Change' }).tap();
      await expect(change).toHaveCount(0);

      // Sign Out in `⋯`, and the new password signs the user in again.
      await more(page, 'Sign Out');
      await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      await page.getByLabel('E-mail address').fill(email);
      await page.getByLabel('Password').fill('a third password 1234');
      await page.getByRole('button', { name: 'Sign in' }).tap();
      await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
    } finally {
      await deleteUser(admin, userId);
      await admin.dispose();
    }
  });
});

test.describe('as an admin made for the test', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('changes the own address with the current password', async ({ page, playwright }) => {
    const admin = await playwright.request.newContext({
      baseURL: WEB_URL,
      storageState: ADMIN_STORAGE_STATE,
      ignoreHTTPSErrors: true,
    });
    const handle = `gui-touch-own-${unique()}`;
    const moved = `${handle}-moved@${GUI_MAIL_DOMAIN}`;
    const password = 'a password for the gui admin';
    const userId = await createUser(admin, {
      email: `${handle}@${GUI_MAIL_DOMAIN}`,
      displayName: `GUI ${handle}`,
      level: 'admin',
      password,
      mustChangePassword: false,
    });
    try {
      await page.goto('/#/admin/users');
      await firstSignIn(page, `${handle}@${GUI_MAIL_DOMAIN}`, password);
      const own = page.getByRole('listitem').filter({ hasText: '(you)' });
      await own.getByRole('button', { name: `Actions of GUI ${handle}` }).tap();
      await menuItem(page, 'Edit…').tap();
      const edit = page.getByRole('dialog', { name: 'Edit User' });
      await edit.getByLabel('E-mail address').fill(moved);
      await edit.getByLabel('Current password').fill(password);
      await edit.getByRole('button', { name: 'Save' }).tap();
      await expect(edit).toHaveCount(0);
      await expect(own).toContainText(`${moved} (you)`);
      await expect(own).toContainText('address not verified');
    } finally {
      await deleteUser(admin, userId);
      await admin.dispose();
    }
  });
});

test('shares a model from its `⋯` in the library', async ({ page, request }) => {
  const handle = `gui-share-${unique()}`;
  const userId = await createUser(request, {
    email: `${handle}@${GUI_MAIL_DOMAIN}`,
    displayName: `GUI ${handle}`,
    level: 'user',
    password: 'a password for the gui user',
    mustChangePassword: false,
  });
  const modelId = await importArchisurance(request);
  try {
    await page.goto('/');
    await page
      .getByRole('listitem')
      .filter({ has: page.locator(`a[href="#/models/${modelId}"]`) })
      .getByRole('button', { name: 'Actions of Archisurance', exact: true })
      .tap();
    await menuItem(page, 'Access…').tap();
    const dialog = page.getByRole('dialog', { name: 'Access to Archisurance' });
    await dialog.getByLabel('Find a user').fill(handle);
    await dialog.getByRole('option', { name: `Choose GUI ${handle}` }).tap();
    await dialog
      .getByRole('combobox', { name: `Give GUI ${handle} the role` })
      .selectOption('editor');
    await dialog.getByRole('button', { name: 'Give' }).tap();
    await expect(dialog.getByRole('combobox', { name: `Role of GUI ${handle}` })).toHaveValue(
      'editor',
    );
    await dialog.getByRole('button', { name: 'Close' }).tap();
    await expect(dialog).toHaveCount(0);
    const grants = await request.get(`/api/models/${modelId}/access`);
    const items = ((await grants.json()) as { items: { user: { id: string }; role: string }[] })
      .items;
    expect(items.find((grant) => grant.user.id === userId)?.role).toBe('editor');
  } finally {
    await deleteModel(request, modelId);
    await deleteUser(request, userId);
  }
});

test('creates a user and changes its level in the administration', async ({ page, request }) => {
  const handle = `gui-touch-admin-${unique()}`;
  const email = `${handle}@${GUI_MAIL_DOMAIN}`;
  const name = `GUI ${handle}`;
  try {
    await page.goto('/');
    await more(page, 'Users…');
    await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#/admin/users');

    // The admin's own `⋯`: the password is changed in the account, with the current one (#561).
    await page
      .getByRole('listitem')
      .filter({ hasText: '(you)' })
      .getByRole('button', { name: 'Actions of Administrator' })
      .tap();
    await expect(page.getByRole('menuitem')).toHaveText(['Edit…', 'Identities…', 'End Sessions']);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem')).toHaveCount(0);

    // `+`: New User… with a typed password.
    await page.getByRole('button', { name: 'New User…', exact: true }).tap();
    const create = page.getByRole('dialog', { name: 'New User' });
    await create.getByLabel('E-mail address').fill(email);
    await create.getByLabel('Name', { exact: true }).fill(name);
    await create.getByLabel('Level').selectOption('user');
    await create.getByLabel('Set a password now').check();
    await create.getByLabel('New password').fill('a first password 1234');
    await create.getByLabel('Must change the password at the first login').uncheck();
    await create.getByRole('button', { name: 'Create' }).tap();
    await expect(create).toHaveCount(0);
    const row = page.getByRole('listitem').filter({ hasText: email });
    await expect(row).toHaveAccessibleName(`${email}: ${name} · User · address not verified`);

    // The user's `⋯`: Edit… changes the level.
    await row.getByRole('button', { name: `Actions of ${name}` }).tap();
    await menuItem(page, 'Edit…').tap();
    const edit = page.getByRole('dialog', { name: 'Edit User' });
    await edit.getByLabel('Level').selectOption('model-admin');
    await edit.getByRole('button', { name: 'Save' }).tap();
    await expect(edit).toHaveCount(0);
    await expect(row).toHaveAccessibleName(
      `${email}: ${name} · Model administrator · address not verified`,
    );
    expect((await userOf(request, email))?.level).toBe('model-admin');
  } finally {
    // Also after a failure halfway: the user is found by its address.
    const made = await userOf(request, email);
    if (made !== undefined) {
      await deleteUser(request, made.id);
    }
  }
});

test('keeps a picker with what was typed while the app-api does not answer, also when the message is put away (#580)', async ({
  page,
}) => {
  // The Layered View: without a view in the route, the shell opens its view picker.
  await page.goto(`/#/models/${DEMO_MODEL}/views/4056`);
  await page.getByRole('button', { name: 'Search the Model' }).tap();
  const search = page.getByRole('dialog', { name: 'Search the Model' });
  await search.getByRole('searchbox').fill('Client');

  await stopAnswering(page);
  await returnAfterAMinute(page);
  const notice = page
    .getByRole('alert')
    .filter({ hasText: 'The App API does not answer as it should.' });
  await expect(notice).toBeVisible();
  // It lies over the picker, and a tap on it is none outside the picker, which would close that.
  await notice.getByRole('button', { name: 'Dismiss' }).tap();
  await expect(notice).toHaveCount(0);
  await expect(search.getByRole('searchbox')).toHaveValue('Client');
});
