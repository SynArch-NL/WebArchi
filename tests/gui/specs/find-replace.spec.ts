// Find/Replace (iteration 14, workset 6) in the model tree and in a view, on copies of Archisurance
// that each test imports and deletes again, never on the demo model. Replace All is one edit, which
// one Undo takes back. After every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  openModel,
  selectClient,
  treeRow,
} from '../support.ts';

const LAYERED = '4056';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = '';
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
});

/** How many names of the model's tree hold the text, case sensitive, without folders and relations. */
async function matching(request: APIRequestContext, text: string): Promise<number> {
  const query = new URLSearchParams({ text, matchCase: 'true', from: '' });
  const response = await request.get(`/api/models/${modelId}/find?${query.toString()}`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { total: number }).total;
}

function dialog(page: Page) {
  return page.getByRole('dialog', { name: 'Find/Replace' });
}

test('finds in the model tree, and renames every match as one edit', async ({ page, request }) => {
  const customers = await matching(request, 'Customer');
  expect(customers).toBeGreaterThan(1);
  await selectClient(page);
  await page.keyboard.press('Control+f');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('combobox', { name: 'Find:' })).toBeFocused();
  await dialog(page).getByRole('combobox', { name: 'Find:' }).fill('Customer');
  await dialog(page).getByRole('checkbox', { name: 'Case Sensitive' }).check();
  await dialog(page).getByRole('button', { name: 'Find', exact: true }).click();
  const selected = page.locator('[role="treeitem"][aria-selected="true"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('aria-label', /Customer/);

  // Find All selects every match; the tree draws only the rows in sight.
  await dialog(page).getByRole('button', { name: 'Find All' }).click();
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();
  await expect(treeRow(page, 'Customer Relations', 4)).toHaveAttribute('aria-selected', 'true');

  await dialog(page).getByRole('combobox', { name: 'Replace With:' }).fill('Patron');
  await dialog(page).getByRole('button', { name: 'Replace All' }).click();
  await expect(page.getByRole('button', { name: 'Undo Rename' })).toBeVisible();
  await expect.poll(() => matching(request, 'Customer')).toBe(0);
  expect(await matching(request, 'Patron')).toBe(customers);

  // One Undo takes the whole Replace All back.
  await page.getByRole('button', { name: 'Undo Rename' }).click();
  await expect(page.getByRole('button', { name: 'Redo Rename' })).toBeVisible();
  await expect.poll(() => matching(request, 'Customer')).toBe(customers);

  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test('finds in a view, wrapping around, and replaces what it shows', async ({ page, request }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  const client = figure(page, LAYERED, 'Client');
  await client.click({ position: { x: 20, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await client.click({ button: 'right', position: { x: 20, y: 30 } });
  await page.getByRole('menuitem', { name: /^Find\/Replace/ }).click();
  await expect(dialog(page).getByRole('checkbox', { name: 'Include Folders' })).toBeDisabled();
  await dialog(page).getByRole('combobox', { name: 'Find:' }).fill('Insur');
  // Client is the last object of the view: Find starts again at the first.
  await dialog(page).getByRole('button', { name: 'Find', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: /^Insurance Application Service/ }),
  ).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Find', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: /^Insurer / })).toBeVisible();

  // Replace changes the selected match: the name of its element.
  await dialog(page).getByRole('combobox', { name: 'Find:' }).fill('Insurer');
  await dialog(page).getByRole('combobox', { name: 'Replace With:' }).fill('Underwriter');
  await dialog(page).getByRole('checkbox', { name: 'Whole Word' }).check();
  await dialog(page).getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(figure(page, LAYERED, 'Underwriter')).toBeVisible();
  expect(await matching(request, 'Underwriter')).toBe(1);

  // Replace All is one Replace Text.
  await dialog(page).getByRole('checkbox', { name: 'Whole Word' }).uncheck();
  await dialog(page).getByRole('combobox', { name: 'Find:' }).fill('Insur');
  await dialog(page).getByRole('combobox', { name: 'Replace With:' }).fill('Assur');
  await dialog(page).getByRole('button', { name: 'Replace All' }).click();
  await expect(figure(page, LAYERED, 'Assurant')).toBeVisible();
  await expect(figure(page, LAYERED, 'Insurant')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo Replace Text' }).click();
  await expect(figure(page, LAYERED, 'Insurant')).toBeVisible();
  await expect(figure(page, LAYERED, 'Underwriter')).toBeVisible();

  await dialog(page).getByRole('combobox', { name: 'Find:' }).press('Escape');
  await expect(dialog(page)).toHaveCount(0);
});
