// The session (ADR-0016, iteration 20 workset 7; ADR-0017, iteration 20c): the login in place of
// the screens with the link to a model kept, a wrong password told, the user in the header,
// signing out, the first sign-in of a made user with the code that verifies its address and the
// forced change of a given password, and the sign-in by a code mailed instead of a password; and
// the screens that stay while the app-api does not answer, and a sign-out in such a moment (#580); and
// a sign-out while an edit waits for the answer to another one, on a copy of Archisurance (#612).
// These tests start without the storage state of the others, but the last four; the codes are read
// from the smoke stack's Mailpit.

import { expect, test } from '../test.ts';

import {
  ADMIN_STORAGE_STATE,
  MUTATION_HEADERS,
  SIGNED_OUT,
  SMOKE_ADMIN,
  WEB_URL,
} from '../auth.ts';
import { GUI_MAIL_DOMAIN, codeFor } from '../mailpit.ts';
import {
  DEMO_MODEL,
  deleteModel,
  importArchisurance,
  openModel,
  returnAfterAMinute,
  selectClient,
  stopAnswering,
  treeRow,
} from '../support.ts';

test.use({ storageState: SIGNED_OUT });

test('shows the login without a session, keeps the link to a model, and signs out again', async ({
  page,
}) => {
  await page.goto(`/#/models/${DEMO_MODEL}`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('E-mail address').fill(SMOKE_ADMIN.email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('The e-mail address or the password is wrong.');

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

test('verifies a made user at the first sign-in with the mailed code, then makes it change a given password without the current one', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const email = `gui-fresh-${Date.now().toString(36)}@${GUI_MAIL_DOMAIN}`;
  const created = await admin.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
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
    const asked = Date.now();
    await page.getByLabel('E-mail address').fill(email);
    await page.getByLabel('Password').fill('a first password 1234');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(
      `Your e-mail address is not verified yet. We sent a code to ${email}: enter it to sign in, which verifies the address.`,
    );
    const code = await codeFor(email, asked);
    await page
      .getByLabel('Code', { exact: true })
      .fill(String((Number(code) + 1) % 100_000_000).padStart(8, '0'));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('The code is wrong or no longer valid.');
    await page.getByLabel('Code', { exact: true }).fill(code);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Change Password' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(
      'Your password must be changed before you continue.',
    );
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Models' })).toHaveCount(0);

    // The session began with the code, which proved the address: no current password is asked.
    await expect(page.getByLabel('Current password')).toHaveCount(0);
    await expect(
      page.getByText(
        'You signed in with a code from your mail, so your current password is not needed.',
      ),
    ).toBeVisible();
    await page.getByLabel('New password', { exact: true }).fill('a brand new password 1');
    await page.getByLabel('Repeat the new password').fill('a brand new password 1');
    await page.getByRole('button', { name: 'Change' }).click();
    await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Signed in as Fresh user' })).toBeVisible();

    // The address is verified from then on: the admin sees it so.
    const record = await admin.get(`/api/users/${userId}`);
    expect(((await record.json()) as { emailVerified?: boolean }).emailVerified).toBe(true);
  } finally {
    const deleted = await admin.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
    await admin.dispose();
  }
});

test('signs a user without a password in by a mailed code, and lets it set a first password', async ({
  page,
  playwright,
}) => {
  const admin = await playwright.request.newContext({
    baseURL: WEB_URL,
    storageState: ADMIN_STORAGE_STATE,
    ignoreHTTPSErrors: true,
  });
  const email = `gui-code-${Date.now().toString(36)}@${GUI_MAIL_DOMAIN}`;
  const created = await admin.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: { email, displayName: 'Code user', level: 'user' },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  try {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'E-mail Me a Code Instead' })).toBeDisabled();
    await page.getByLabel('E-mail address').fill(email);
    const asked = Date.now();
    await page.getByRole('button', { name: 'E-mail Me a Code Instead' }).click();
    await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText(
      `We sent a code to ${email}. It is valid for ten minutes.`,
    );
    await page.getByLabel('Code', { exact: true }).fill(await codeFor(email, asked));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();

    // Without a password, the user sets a first one, without a current one.
    await page.getByRole('button', { name: 'Signed in as Code user' }).click();
    await page.getByRole('menuitem', { name: 'Set Password...' }).click();
    const dialog = page.getByRole('dialog', { name: 'Set Password' });
    await expect(dialog.getByLabel('Current password')).toHaveCount(0);
    await dialog.getByLabel('New password', { exact: true }).fill('a first own password 1');
    await dialog.getByLabel('Repeat the new password').fill('a first own password 1');
    await dialog.getByRole('button', { name: 'Change' }).click();
    await expect(dialog).toHaveCount(0);

    // The password signs in from then on, without a code: the address is verified.
    await page.getByRole('button', { name: 'Signed in as Code user' }).click();
    await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
    await page.getByLabel('E-mail address').fill(email);
    await page.getByLabel('Password').fill('a first own password 1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
  } finally {
    const deleted = await admin.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
    await admin.dispose();
  }
});

test.describe('while the app-api does not answer', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('keeps the workbench and what was typed, says so, and goes on after an answer (#580)', async ({
    page,
  }) => {
    await page.goto(`/#/models/${DEMO_MODEL}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const filter = page.getByRole('searchbox', { name: 'Filter the model tree' });
    await filter.fill('Client');
    await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
    await page.getByRole('menuitem', { name: 'Change Password...' }).click();
    const typed = page.getByLabel('New password', { exact: true });
    await typed.fill('typed and not sent');

    const answerAgain = await stopAnswering(page);
    await returnAfterAMinute(page);
    const notice = page.getByText('The App API does not answer as it should.');
    await expect(notice).toBeVisible();
    const modelFailed = page.getByText('The model could not be read again:');
    await expect(modelFailed).toBeVisible();
    await expect(typed).toHaveValue('typed and not sent');
    await expect(filter).toHaveValue('Client');

    await answerAgain();
    await returnAfterAMinute(page);
    await expect(notice).toHaveCount(0);
    await expect(modelFailed).toHaveCount(0);
    await expect(typed).toHaveValue('typed and not sent');
    await expect(filter).toHaveValue('Client');
  });

  test('keeps the model tree with its selection when the event stream is refused too, and reads it again by itself (#580)', async ({
    page,
  }) => {
    await page.clock.install();
    // Refused from the start, as a stream that is open does not end with the other calls here.
    await page.route('**/api/models/*/events', (route) => route.fulfill({ status: 503 }));
    await page.goto(`/#/models/${DEMO_MODEL}`);
    const view = treeRow(page, 'Layered View');
    await view.click();
    await expect(view).toHaveAttribute('aria-selected', 'true');
    const rows = await page.getByRole('treeitem').count();

    const answerAgain = await stopAnswering(page);
    // The next try of the stream is refused, more than a minute after the tree was read.
    await page.clock.fastForward(61_000);
    const notes = page.getByRole('treeitem').filter({ hasText: 'could not be read' });
    await expect(notes).not.toHaveCount(0);
    await expect(page.getByRole('treeitem')).toHaveCount(rows);
    await expect(view).toHaveAttribute('aria-selected', 'true');

    await answerAgain();
    await page.clock.fastForward(15_000);
    await expect(notes).toHaveCount(0);
    await expect(page.getByText('The model could not be read again:')).toHaveCount(0);
    await expect(page.getByRole('treeitem')).toHaveCount(rows);
    await expect(view).toHaveAttribute('aria-selected', 'true');
  });

  test('says that the user is still signed in until a sign-out is answered, and shows the sign-in screen then (#580)', async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto(`/#/models/${DEMO_MODEL}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    const answerAgain = await stopAnswering(page);
    await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
    await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
    const told = page.getByRole('heading', { name: 'You are still signed in' });
    const signIn = page.getByRole('heading', { name: 'Sign in', exact: true });
    await expect(told).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toHaveCount(0);

    // It asks again by itself, and tells the same while nothing answers.
    const asking = page.getByText('Signing you out…');
    await expect(asking).toHaveCount(0);
    const again = page.waitForResponse(
      (response) => response.request().method() === 'DELETE' && response.status() === 503,
    );
    await page.clock.fastForward(15_000);
    await again;
    await expect(asking).toHaveCount(0);
    await expect(told).toBeVisible();
    await expect(signIn).toHaveCount(0);

    await answerAgain();
    await page.clock.fastForward(15_000);
    await expect(signIn).toBeVisible();
    await expect(told).toHaveCount(0);
    // The cookie is gone: a reload stays at the sign-in screen, with the route kept.
    await page.reload();
    await expect(signIn).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#/models/${DEMO_MODEL}`);
  });
});

test.describe('with an edit that waits for the answer to another one', () => {
  test.use({ storageState: ADMIN_STORAGE_STATE });

  test('ends the session after both are stored, and shows them after the next sign-in (#612)', async ({
    page,
    request,
  }) => {
    const modelId = await importArchisurance(request);
    try {
      await openModel(page, modelId);
      await selectClient(page);
      const calls: string[] = [];
      page.on('request', (call) => {
        if (call.method() !== 'GET') {
          calls.push(`${call.method()} ${new URL(call.url()).pathname.split('/').at(-1) ?? ''}`);
        }
      });
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/models/*/operations', async (route) => {
        await released;
        await route.continue();
      });

      const documentation = page.getByRole('textbox', { name: 'Documentation:' });
      await documentation.fill('Written before the sign-out.');
      await documentation.press('Control+Enter');
      await expect.poll(() => calls).toEqual(['POST operations']);
      await treeRow(page, 'Front Office', 4).click();
      await page.keyboard.press('F2');
      await page.getByRole('textbox', { name: 'New name' }).fill('Client Services');
      await page.keyboard.press('Enter');

      await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
      await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
      await expect(page.getByText('A change of yours is still being stored.')).toBeVisible();
      expect(calls).toEqual(['POST operations']);
      release();
      await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
      expect(calls).toEqual(['POST operations', 'POST operations', 'DELETE session']);
      await expect(page.getByRole('alert')).toHaveCount(0);

      await page.getByLabel('E-mail address').fill(SMOKE_ADMIN.email);
      await page.getByLabel('Password').fill(SMOKE_ADMIN.password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
      await selectClient(page);
      await expect(documentation).toHaveValue('Written before the sign-out.');
      await expect(treeRow(page, 'Client Services', 4)).toBeVisible();
    } finally {
      await deleteModel(request, modelId);
    }
  });
});
