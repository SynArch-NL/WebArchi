// The import of another model into the open model (iteration 17, workset 7): "Import ▸ Another
// Model Into Selected Model..." in the model tree's menu, Archi's dialog with its options, the
// Status Log, the new folder in the tree, the import undone as one command, and the export
// checked by Archi's checker. On a copy of Archisurance that the test imports and deletes again.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  openModel,
  treeRow,
} from '../support.ts';

const IMPORTER_TEST = new URL(
  '../../../archi-master/tests/com.archimatetool.modelimporter.tests/testdata/test.archimate',
  import.meta.url,
);

test("imports Archi's importer test model into a model, shows the Status Log, and undoes it", async ({
  page,
  request,
}) => {
  const modelId = await importArchisurance(request);
  try {
    await page.goto('/');
    await page.evaluate(() => {
      window.localStorage.removeItem('webarchi.modelImport');
    });
    await openModel(page, modelId);

    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Import/ }).click();
    await page
      .getByRole('menu', { name: 'Import' })
      .getByRole('menuitem', { name: 'Another Model Into Selected Model...' })
      // A click without moving the pointer, which would open the other submenu on its way.
      .dispatchEvent('click');

    const dialog = page.getByRole('dialog', { name: 'Import Model' });
    await expect(dialog.getByRole('button', { name: 'Import' })).toBeDisabled();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'test.archimate',
      mimeType: 'application/octet-stream',
      buffer: readFileSync(IMPORTER_TEST),
    });
    await expect(
      dialog.getByRole('checkbox', { name: 'Update model information and top-level folders' }),
    ).toBeDisabled();
    await dialog.getByRole('button', { name: 'Import' }).click();

    const log = page.getByRole('log', { name: 'Status Log' });
    await expect(log).toContainText("[Info] Folder added: 'Folder1'", { timeout: 60_000 });
    await expect(log).toContainText("[Info] View added: 'View 2'");
    await page
      .getByRole('dialog', { name: 'Import Model' })
      .getByRole('button', { name: 'Close' })
      .click();

    // The new folder is in the tree, and one undo takes the whole import back.
    await treeRow(page, 'Business', 2).click();
    await page.keyboard.press('ArrowRight');
    await expect(treeRow(page, 'Folder1', 3)).toBeVisible();
    await exportPassesTheChecker(request, modelId);
    await page.getByRole('button', { name: 'Undo Import Model' }).click();
    await expect(treeRow(page, 'Folder1', 3)).toHaveCount(0);
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
