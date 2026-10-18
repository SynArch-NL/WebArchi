// Archi's CSV files (iteration 17, workset 9): "Model To CSV..." from the library's Export menu,
// with Archi's options and the three files in one zip; and "Import ▸ CSV Data Into Selected
// Model..." in the model tree's menu with Archi's test files, which rename the model and add its
// elements, undone as one command, with the export checked by Archi's checker. The demo model is
// only read; the copy of Archisurance that the import edits is deleted again.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import {
  DEMO_MODEL,
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  openModel,
  treeRow,
} from '../support.ts';

const CSV_DATA = new URL(
  '../../../archi-master/tests/com.archimatetool.csv.tests/testdata/',
  import.meta.url,
);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.localStorage.removeItem('webarchi.csvExport');
  });
});

test('exports the demo model as three CSV files in one zip', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('row')
    .filter({ has: page.locator(`a[href="#/models/${DEMO_MODEL}"]`) })
    .getByRole('button', { name: 'Export Archisurance' })
    .click();
  await page.getByRole('menuitem', { name: 'Model To CSV...' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Model to CSV files' });
  await dialog.getByRole('textbox', { name: 'File prefix:' }).fill('demo-');
  await expect(dialog.getByRole('list', { name: 'Output Files' })).toContainText(
    'demo-elements.csv',
  );
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Archisurance.zip');
  const bytes = readFileSync(await download.path());
  expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]);
  const text = bytes.toString('latin1');
  for (const name of ['demo-elements.csv', 'demo-relations.csv', 'demo-properties.csv']) {
    expect(text).toContain(name);
  }
});

test("imports Archi's CSV test files into a model, and undoes it", async ({ page, request }) => {
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Import/ }).click();
    await page
      .getByRole('menu', { name: 'Import' })
      .getByRole('menuitem', { name: 'CSV Data Into Selected Model...' })
      // A click without moving the pointer, which would open the other submenu on its way.
      .dispatchEvent('click');
    const dialog = page.getByRole('dialog', { name: 'Import CSV' });
    await dialog.locator('input[type="file"]').setInputFiles(
      ['test1-elements.csv', 'test1-relations.csv', 'test1-properties.csv'].map((name) => ({
        name,
        mimeType: 'text/csv',
        buffer: readFileSync(new URL(name, CSV_DATA)),
      })),
    );
    await dialog.getByRole('button', { name: 'Import' }).click();
    // The model row of the file renames the model.
    await expect(page.getByRole('heading', { level: 1, name: 'Test Model' })).toBeVisible({
      timeout: 60_000,
    });
    await exportPassesTheChecker(request, modelId);
    await page.getByRole('button', { name: 'Undo Import Model' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
