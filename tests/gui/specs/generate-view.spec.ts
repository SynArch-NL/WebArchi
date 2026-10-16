// Generate View For... (iteration 14, workset 5) from the model tree and from a view, on copies of
// Archisurance that each test imports and deletes again, never on the demo model. After every flow
// the export passes Archi's checker.

import { expect, test, type Page } from '@playwright/test';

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

/** The boxes of the figures of a view, on the screen. */
async function boxes(page: Page, viewId: string) {
  const figures = await page.locator(`[data-view="${viewId}"] > svg > g > g:first-child > g`).all();
  const result: { x: number; y: number; width: number; height: number }[] = [];
  for (const each of figures) {
    const box = await each.boundingBox();
    if (box !== null) {
      result.push(box);
    }
  }
  return result;
}

test('generates a view for an element of the tree, opens it, and undoes it', async ({
  page,
  request,
}) => {
  await selectClient(page);
  await page.keyboard.press('Control+g');
  const dialog = page.getByRole('dialog', { name: 'Generate View' });
  await expect(dialog.getByRole('textbox', { name: 'View Name:' })).toHaveValue(
    'Generated View for Client',
  );
  await expect(dialog.getByRole('combobox', { name: 'Viewpoint:' })).toHaveValue('');
  await dialog.getByRole('button', { name: 'OK' }).click();

  // The new view opens in its tab.
  const tab = page.locator('.dv-default-tab-content').filter({
    hasText: 'Generated View for Client',
  });
  await expect(tab).toHaveCount(1);
  const viewId = await page.locator('[data-view]:visible').last().getAttribute('data-view');
  if (viewId === null) {
    throw new Error('No generated view');
  }
  await expect(figure(page, viewId, 'Client')).toBeVisible();
  // No two objects of the view overlap.
  const laid = await boxes(page, viewId);
  expect(laid.length).toBeGreaterThan(1);
  for (const [index, a] of laid.entries()) {
    for (const b of laid.slice(index + 1)) {
      const overlap =
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap).toBe(false);
    }
  }

  const url = `/api/models/${modelId}/views/${viewId}`;
  expect((await request.get(url)).status()).toBe(200);
  await page.getByRole('button', { name: 'Undo Generate View' }).click();
  await expect(page.getByRole('button', { name: 'Redo Generate View' })).toBeVisible();
  expect((await request.get(url)).status()).toBe(404);
});

test('generates a view for an element of a view, with every connection and a viewpoint', async ({
  page,
}) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  const client = figure(page, LAYERED, 'Client');
  await client.click({ position: { x: 20, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await client.click({ button: 'right', position: { x: 20, y: 30 } });
  await page.getByRole('menuitem', { name: /^Generate View For/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate View' });
  await dialog.getByRole('combobox', { name: 'Viewpoint:' }).selectOption('organization');
  await dialog.getByRole('checkbox', { name: 'Add all available connections' }).check();
  await dialog.getByRole('textbox', { name: 'View Name:' }).fill('Client and its organisation');
  await dialog.getByRole('button', { name: 'OK' }).click();

  await expect(treeRow(page, 'Client and its organisation', 3)).toBeVisible();
  await expect(
    page.locator('.dv-default-tab-content').filter({ hasText: 'Client and its organisation' }),
  ).toHaveCount(1);

  // The dialog offers the viewpoint and the option again.
  await page.locator('.dv-default-tab-content').filter({ hasText: 'Layered View' }).click();
  await client.click({ position: { x: 20, y: 30 } });
  await page.keyboard.press('Control+g');
  await expect(dialog.getByRole('combobox', { name: 'Viewpoint:' })).toHaveValue('organization');
  await expect(
    dialog.getByRole('checkbox', { name: 'Add all available connections' }),
  ).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});
