// The model tree and the hints: Archi's folders, order, icons, keyboard, the menu while the tree
// reads, its submenus by the pointer and the keys in turn, and the hint of the selection.

import { expect, test } from '../test.ts';

import { DEMO_MODEL, openFolders, openSubmenu, openWorkbench, treeRow } from '../support.ts';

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

test('keeps the entries of its menu while the tree reads, so nothing moves under the pointer', async ({
  page,
}) => {
  // The model's folders are held back until a submenu is open: once the tree has read them, the
  // model can open further and its menu would offer Expand, one row above the rest. The menu
  // keeps the entries it opened with, as Archi fills a menu when it shows; before, the rows moved
  // down under the pointer and Import ▸ took the place of the open Export ▸
  // (exchange.spec.ts failed on it twice in CI).
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/models/${DEMO_MODEL}/tree`, async (route) => {
    await held;
    await route.continue();
  });
  try {
    await page.reload();
    const model = treeRow(page, 'Archisurance', 1);
    await expect(model).toContainText('Reading…');
    await model.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Model tree menu' });
    await expect(menu.getByRole('menuitem', { name: /^Export/ })).toBeVisible();
    const opened = await menu.getByRole('menuitem').allTextContents();
    // Without the folders, the open model offers Collapse and no Expand yet.
    expect(opened).toContain('Collapse');
    expect(opened).not.toContain('Expand');
    await openSubmenu(page, 'Export');

    release();
    await expect(treeRow(page, 'Strategy', 2)).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText(opened);
    await expect(menu.getByRole('menuitem', { name: /^Export/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(
      page
        .getByRole('menu', { name: 'Export' })
        .getByRole('menuitem', { name: 'Model To Open Exchange File...' }),
    ).toBeFocused();
    await expect(page.getByRole('menu', { name: 'Import' })).toHaveCount(0);
  } finally {
    release();
  }
});

test('goes on with the keys in the submenu that shows, whatever the pointer did before', async ({
  page,
}) => {
  await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Model tree menu' });
  const exportItem = menu.getByRole('menuitem', { name: /^Export/ });
  // From one submenu to another.
  await openSubmenu(page, 'Import');
  const exports = await openSubmenu(page, 'Export');
  await expect(page.getByRole('menu')).toHaveCount(2);
  const first = exports.getByRole('menuitem', { name: 'Model To Open Exchange File...' });
  const second = exports.getByRole('menuitem', { name: 'Model To CSV...' });
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(second).toBeFocused();
  // A press on the item of the open submenu, where the pointer rests.
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(exports).toHaveCount(0);
  await expect(exportItem).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Export Model to CSV files' })).toBeVisible();
});
