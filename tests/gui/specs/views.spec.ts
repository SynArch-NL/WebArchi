// Views in the editor area: opening, selecting, linking with the tree, the outline, and the
// viewpoint filter of the tree.

import { expect, test } from '@playwright/test';

import {
  figure,
  openFolders,
  openWorkbench,
  propertiesTab,
  selectClient,
  treeRow,
  viewCanvas,
  viewRoot,
} from '../support.ts';

const LAYERED = '4056';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
});

test('opens a view from the tree in a tab, and shows what a press selects', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(page.locator('.dv-default-tab', { hasText: 'Layered View' })).toBeVisible();
  const client = figure(page, LAYERED, 'Client');
  await expect(client).toBeVisible();
  await client.click({ position: { x: 8, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  // The selection's border and eight handles.
  await expect(viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect')).toHaveCount(
    9,
  );
  // The tree is not linked by default.
  await expect(treeRow(page, 'Layered View', 3)).toHaveAttribute('aria-selected', 'true');
});

test('links the view and the tree with "Link to Editor"', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await page.getByRole('button', { name: 'Link to Editor' }).click();
  await figure(page, LAYERED, 'Client').click({ position: { x: 8, y: 30 } });
  await expect(treeRow(page, 'Client', 4)).toHaveAttribute('aria-selected', 'true');
  await openFolders(page, ['Processes', 3]);
  await treeRow(page, 'Handle Claim', 4).click();
  await expect(viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect')).toHaveCount(
    9,
  );
});

test('opens a view from "Used in Views" with the concept selected', async ({ page }) => {
  await selectClient(page);
  await propertiesTab(page, 'Analysis').click();
  await page
    .getByRole('list', { name: 'Used in Views:' })
    .getByRole('button', { name: 'Layered View' })
    .dblclick();
  await expect(viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect')).toHaveCount(
    9,
  );
});

test('moves the view from the outline', async ({ page }) => {
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
  const root = viewRoot(page, LAYERED);
  const before = await root.getAttribute('transform');
  const outline = page.getByRole('img', { name: 'Outline of the active view' });
  const box = await outline.boundingBox();
  if (box === null) {
    throw new Error('The outline has no box');
  }
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.9);
  await expect(root).not.toHaveAttribute('transform', before ?? '');
});

test("greys in the tree what the active view's viewpoint does not allow", async ({ page }) => {
  await treeRow(page, 'Organisation Structure View', 3).dblclick();
  await expect(
    page.locator('.dv-default-tab', { hasText: 'Organisation Structure View' }),
  ).toBeVisible();
  await openFolders(page, ['Business', 2], ['Processes', 3]);
  await expect(treeRow(page, 'Handle Claim', 4).locator('span[class*="ghost"]')).toBeVisible();
  await openFolders(page, ['Actors', 3]);
  await expect(treeRow(page, 'Client', 4).locator('span[class*="ghost"]')).toHaveCount(0);
});
