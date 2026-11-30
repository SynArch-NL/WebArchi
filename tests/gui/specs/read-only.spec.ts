// A reader's workbench (ADR-0016, iteration 20 workset 8b): a user made for the test, given `reader`
// on an imported model, signs in and opens a view: no palette, no edits in the tree's menu, the
// name field disabled, and Delete refused with a message. Then the admin takes the grant away, and
// the reader's next read sends them back to the library with a message. The user and the model are
// made and deleted by the test.

import { expect, test } from '@playwright/test';

import { MUTATION_HEADERS, SIGNED_OUT, WEB_URL } from '../auth.ts';
import { GUI_MAIL_DOMAIN, firstSignIn } from '../mailpit.ts';
import { deleteModel, importArchisurance, treeRow } from '../support.ts';

const LAYERED = '4056';
const PASSWORD = 'a password for the gui reader';
const READ_ONLY = 'You may read this model, not change it.';

test('shows a reader the model without the palette and the edits, and sends them to the library when the grant goes', async ({
  request,
  browser,
}) => {
  const name = `gui-reader-${Date.now().toString(36)}`;
  const email = `${name}@${GUI_MAIL_DOMAIN}`;
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
      displayName: `GUI ${name}`,
      level: 'user',
      password: PASSWORD,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  const modelId = await importArchisurance(request);
  const given = await request.put(`/api/models/${modelId}/access/${userId}`, {
    headers: MUTATION_HEADERS,
    data: { role: 'reader' },
  });
  expect(given.status()).toBe(200);
  // The reader's own browser context, without the admin's storage state.
  const context = await browser.newContext({
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true,
    storageState: SIGNED_OUT,
  });
  try {
    const theirs = await context.newPage();
    await theirs.goto(`/#/models/${modelId}/views/${LAYERED}`);
    // The first sign-in verifies the address with the mailed code (ADR-0017).
    await firstSignIn(theirs, email, PASSWORD);
    await expect(theirs.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    await expect(theirs.locator(`[data-view="${LAYERED}"] > div > svg`)).toBeVisible();
    await expect(theirs.getByRole('complementary', { name: 'Palette' })).toHaveCount(0);

    await treeRow(theirs, 'Views', 2).click({ button: 'right' });
    const menu = theirs.getByRole('menu');
    await expect(menu).toBeVisible();
    for (const edit of [
      'New',
      'Delete',
      'Rename...',
      'Cut',
      'Paste',
      'Import',
      'Save As Template...',
    ]) {
      await expect(menu.getByRole('menuitem', { name: edit }), edit).toHaveCount(0);
    }
    await expect(menu.getByRole('menuitem', { name: 'Properties' })).toBeVisible();
    await theirs.keyboard.press('Escape');

    await treeRow(theirs, 'Views', 2).click();
    await expect(theirs.getByRole('textbox', { name: 'Name:' })).toBeDisabled();
    await treeRow(theirs, 'Views', 2).press('Delete');
    await expect(theirs.getByText(READ_ONLY)).toBeVisible();

    // The admin takes the grant away; the reader's next read of the model meets the refusal.
    const taken = await request.delete(`/api/models/${modelId}/access/${userId}`, {
      headers: MUTATION_HEADERS,
    });
    expect(taken.status()).toBe(204);
    // The window regains focus: the model is read again (TanStack Query listens on the window).
    await theirs.evaluate(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(theirs.getByRole('heading', { level: 1, name: 'WebArchi' })).toBeVisible();
    await expect(theirs.getByText('You no longer have access to Archisurance.')).toBeVisible();
  } finally {
    await context.close();
    await deleteModel(request, modelId);
    const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
});
