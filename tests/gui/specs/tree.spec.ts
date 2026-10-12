// The model tree and the hints: Archi's folders, order, icons, keyboard, and the hint of the
// selection.

import { expect, test } from '@playwright/test';

import { openFolders, openWorkbench, treeRow } from '../support.ts';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
});

test("shows the model's folders in Archi's order, with Archi's icons", async ({ page }) => {
  const top = page.locator('[role="treeitem"][aria-level="2"]');
  await expect(top).toHaveText([
    'Strategy',
    'Business',
    'Application',
    'Technology & Physical',
    'Motivation',
    'Implementation & Migration',
    'Other',
    'Relations',
    'Views',
  ]);
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  const icon = treeRow(page, 'Client', 4).locator('img');
  await expect(icon).toHaveAttribute('src', '/icons/archimate/business-actor.png');
  expect(await icon.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});

test('offers Undo and Redo of the edits of the model, with nothing to undo yet', async ({
  page,
}) => {
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeDisabled();
  await expect(undo).toHaveAttribute('title', 'Nothing to undo');
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
  // The keys do nothing without history, and the tree keeps working.
  await treeRow(page, 'Strategy', 2).click();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await expect(page.getByRole('region', { name: 'Messages' })).toHaveCount(0);
  await expect(treeRow(page, 'Strategy', 2)).toHaveAttribute('aria-selected', 'true');
});

test('moves the selection with the keyboard and opens folders with it', async ({ page }) => {
  await treeRow(page, 'Strategy', 2).click();
  await page.keyboard.press('ArrowDown');
  await expect(treeRow(page, 'Business', 2)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(treeRow(page, 'Actors', 3)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(treeRow(page, 'Business', 2)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', { level: 2, name: 'Business' })).toBeVisible();
});

test('shows the hint of the selected concept type and viewpoint', async ({ page }) => {
  const hints = page.getByRole('article');
  await treeRow(page, 'Layered View', 3).click();
  await expect(hints.getByRole('heading', { name: 'Layered Viewpoint' })).toBeVisible();
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await expect(hints.getByRole('heading', { name: 'Business Actor' })).toBeVisible();
  await expect(hints).toContainText('represents a business entity');
});
