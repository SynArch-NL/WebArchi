// An image larger than its object, scaled down to fit in it (#215; a deliberate deviation from
// Archi, which draws it at its own size and clips it): a specialization with a picture of 1024 by
// 1024 pixels, made in the Specializations Manager and given to Client, shows whole on Client's
// object in the Layered View, within the bounds that show it and with its proportions. On a copy of
// Archisurance that the test imports and deletes again.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  openFolders,
  openModel,
  treeRow,
} from '../support.ts';

const LAYERED = '4056';
const LARGE_PNG = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/img/img1.png',
  import.meta.url,
);

test("shows a specialization's large picture whole on its element", async ({ page, request }) => {
  test.setTimeout(120_000);
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Specializations Manager' }).click();
    const manager = page.getByRole('dialog', { name: 'Specializations Manager' });
    await manager.getByRole('button', { name: 'New' }).click();
    const name = manager.getByRole('textbox', { name: 'Name of Specialization 1' });
    await name.fill('Customer');
    await name.press('Enter');
    await manager.getByRole('button', { name: 'Image menu' }).click();
    await page.getByRole('menuitem', { name: 'Choose Image...' }).click();
    const gallery = page.getByRole('dialog', { name: 'My Images' });
    await gallery.getByLabel('Open from File...').setInputFiles({
      name: 'large.png',
      mimeType: 'image/png',
      buffer: readFileSync(LARGE_PNG),
    });
    await expect(gallery).toBeHidden();
    await manager.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('button', { name: 'Undo Change Specializations' })).toBeVisible();

    // Client takes it, and its object in the Layered View shows the picture.
    await page.goto(`/#/models/${modelId}/views/${LAYERED}`);
    await openFolders(page, ['Business', 2], ['Actors', 3]);
    await treeRow(page, 'Client', 4).click();
    const properties = page.getByRole('tabpanel', { name: 'Properties' });
    await properties.getByRole('combobox', { name: 'Specialization:' }).selectOption({
      label: 'Customer',
    });
    await expect(page.getByRole('button', { name: 'Undo Set Specialization' })).toBeVisible();
    const picture = figure(page, LAYERED, 'Client').locator('image');
    await expect(picture).toHaveCount(1, { timeout: 30_000 });
    // Whole within the bounds that show it, square as the picture is, and scaled: unscaled, the
    // picture of 1024 pixels would run far past them.
    const placed = await picture.evaluate((element) => ({
      x: Number(element.getAttribute('x')),
      y: Number(element.getAttribute('y')),
      width: Number(element.getAttribute('width')),
      height: Number(element.getAttribute('height')),
      clipWidth: Number(element.parentElement?.getAttribute('width')),
      clipHeight: Number(element.parentElement?.getAttribute('height')),
    }));
    expect(placed.width).toBe(placed.height);
    expect(placed.height).toBeGreaterThan(20);
    expect(placed.x).toBeGreaterThanOrEqual(0);
    expect(placed.y).toBeGreaterThanOrEqual(0);
    expect(placed.x + placed.width).toBeLessThanOrEqual(placed.clipWidth);
    expect(placed.y + placed.height).toBeLessThanOrEqual(placed.clipHeight);
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
