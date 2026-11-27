// The select actions and Copy As Image to Clipboard of a view (iteration 14, workset 7), on the
// demo model, which they only read: Select in Model Tree for several objects and for the view,
// Select Objects of Same Type, Select All, and the whole view as a PNG on the clipboard.

import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { boxOf, figure, openWorkbench, treeRow, viewCanvas } from '../support.ts';

const LAYERED = '4056';

test.beforeEach(async ({ page }) => {
  await openWorkbench(page);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
});

/** The outlines and handles of the selected objects: nine for each. */
function handles(page: Page) {
  return viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(4) > rect');
}

test('selects the concepts of the selection in the model tree, and the view from its background', async ({
  page,
}) => {
  await figure(page, LAYERED, 'Client').click({ position: { x: 20, y: 30 } });
  await figure(page, LAYERED, 'Insurant').click({
    position: { x: 20, y: 30 },
    modifiers: ['Control'],
  });
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();
  await figure(page, LAYERED, 'Insurant').click({ button: 'right', position: { x: 20, y: 30 } });
  await page.getByRole('menuitem', { name: 'Select in Model Tree' }).click();
  await expect(treeRow(page, 'Client', 4)).toHaveAttribute('aria-selected', 'true');
  await expect(treeRow(page, 'Insurant', 4)).toHaveAttribute('aria-selected', 'true');

  // The view itself, from a right click on its background.
  const box = await boxOf(viewCanvas(page, LAYERED));
  // Above the first group, where the view shows nothing.
  await page.mouse.click(box.x + box.width - 20, box.y + 8, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Select in Model Tree' }).click();
  await expect(treeRow(page, 'Layered View', 3)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveCount(1);
});

test('selects the objects of the same type, and every object with Ctrl+A', async ({ page }) => {
  await figure(page, LAYERED, 'Client').click({ position: { x: 20, y: 30 } });
  await expect(handles(page)).toHaveCount(9);
  await figure(page, LAYERED, 'Client').click({ button: 'right', position: { x: 20, y: 30 } });
  await page.getByRole('menuitem', { name: 'Select Objects of Same Type' }).click();
  // Client and Archisurance, the business actors of the view.
  await expect(handles(page)).toHaveCount(18);
  await expect(page.getByRole('heading', { level: 2, name: '(Multiple Selection)' })).toBeVisible();

  await page.keyboard.press('Control+a');
  const objects = await viewCanvas(page, LAYERED).locator(':scope > g > g:first-child > g').count();
  // Waits for the selection to show: beside the parallel workers it may take a moment (#232).
  await expect.poll(() => handles(page).count()).toBeGreaterThanOrEqual(objects * 9);
});

test('copies the whole view as a PNG image to the clipboard, as the export at 100% makes it', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await figure(page, LAYERED, 'Client').click({ position: { x: 20, y: 30 } });
  await figure(page, LAYERED, 'Client').click({ button: 'right', position: { x: 20, y: 30 } });
  await page.getByRole('menuitem', { name: /^Copy As Image to Clipboard/ }).click();
  const copied = async () =>
    page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      if (!item?.types.includes('image/png')) {
        return undefined;
      }
      const image = await createImageBitmap(await item.getType('image/png'));
      return [image.width, image.height];
    });
  await expect.poll(copied).toBeDefined();
  const size = await copied();

  // The export at 100% has the same size: the whole view with a margin of 10, whatever the
  // selection and the zoom.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('group', { name: 'Export View As Image' })
    .getByRole('button', { name: 'PNG image (100%)' })
    .click();
  const download = await downloading;
  const bytes = readFileSync(await download.path());
  expect(size).toEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]);

  // The key does the same after a zoom.
  await page.getByRole('button', { name: 'Zoom In' }).click();
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.locator(`[data-view="${LAYERED}"]`).focus();
  await page.keyboard.press('Control+Shift+c');
  await expect.poll(copied).toEqual(size);
});
