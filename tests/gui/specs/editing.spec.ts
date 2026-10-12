// Editing in the model tree and the properties (iteration 10), on a copy of Archisurance that
// each test imports and deletes again: never on the demo model.

import { expect, test } from '@playwright/test';

import { deleteModel, importArchisurance, openFolders, openModel, treeRow } from '../support.ts';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

test('renames in the tree with F2 and in the Main tab, and undoes and redoes it', async ({
  page,
}) => {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await page.keyboard.press('F2');
  const field = page.getByRole('textbox', { name: 'New name' });
  await expect(field).toHaveValue('Client');
  await field.fill('Client of Archisurance');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client of Archisurance (Business Actor)' }),
  ).toBeVisible();

  const undo = page.getByRole('button', { name: 'Undo Rename' });
  await undo.click();
  await expect(treeRow(page, 'Client', 4)).toBeVisible();
  await page.getByRole('button', { name: 'Redo Rename' }).click();
  await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();

  // The Name field of the Main tab, applied with Enter, and undone with Ctrl+Z outside the field.
  const name = page.getByRole('textbox', { name: 'Name:' });
  await name.fill('Policyholder');
  await name.press('Enter');
  await expect(treeRow(page, 'Policyholder', 4)).toBeVisible();
  await treeRow(page, 'Policyholder', 4).click();
  await page.keyboard.press('Control+z');
  await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();
  await expect(name).toHaveValue('Client of Archisurance');
});

test('cancels a rename with Escape, and keeps the name of a top-level folder', async ({ page }) => {
  await treeRow(page, 'Views', 2).click();
  await page.keyboard.press('F2');
  await expect(page.getByRole('textbox', { name: 'New name' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Name:' })).toHaveAttribute('readonly', '');

  await treeRow(page, 'Layered View', 3).click();
  await page.keyboard.press('F2');
  await page.getByRole('textbox', { name: 'New name' }).fill('Dropped');
  await page.keyboard.press('Escape');
  await expect(treeRow(page, 'Layered View', 3)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});
