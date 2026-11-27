// The Open Group Exchange Format (iteration 17, workset 4): Archi's export dialog from the
// library's Export menu and from the model tree's Export ▸, the file saved under the name the
// dialog gives, its import through the library's Import, and the refusal of a file that fails the
// XSDs. The demo model is only read; the models that the test imports are deleted again, and the
// export of the imported model passes Archi's checker.

import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  DEMO_MODEL,
  deleteModel,
  exportPassesTheChecker,
  modelIdsNamed,
  treeRow,
} from '../support.ts';

const SAMPLE = new URL(
  '../../../archi-master/tests/org.opengroup.archimate.xmlexchange.tests/testdata/Sample1.xml',
  import.meta.url,
);

function demoRow(page: Page) {
  return page.getByRole('row').filter({ has: page.locator(`a[href="#/models/${DEMO_MODEL}"]`) });
}

/** The model that the page shows, from its URL. */
function shownModel(page: Page): string {
  return decodeURIComponent(new URL(page.url()).hash.split('/')[2] ?? '');
}

test.beforeEach(async ({ page }) => {
  // Archi's defaults for every test: the dialog keeps its options per browser.
  await page.goto('/');
  await page.evaluate(() => {
    window.localStorage.removeItem('webarchi.exchangeExport');
  });
});

test('exports the demo model as an Open Exchange file and imports it as a new model', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await demoRow(page).getByRole('button', { name: 'Export Archisurance' }).click();
  await page.getByRole('menuitem', { name: 'Model To Open Exchange File...' }).click();

  const dialog = page.getByRole('dialog', { name: 'Export Model' });
  await expect(dialog.getByRole('textbox', { name: 'File:' })).toHaveValue('Archisurance.xml');
  await expect(dialog.getByRole('checkbox', { name: 'Include Folder Organization' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Validate after export' })).toBeChecked();
  await dialog.getByRole('combobox', { name: 'Language code:' }).selectOption('en');
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Archisurance in the exchange format');
  await dialog.getByRole('textbox', { name: 'File:' }).fill('Insurance.xml');

  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Insurance.xml');
  const text = readFileSync(await download.path(), 'utf8');
  expect(text).toContain('<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"');
  expect(text).toContain('<dc:title>Archisurance in the exchange format</dc:title>');
  expect(text).toContain('<organizations>');
  expect(text).toContain('<name xml:lang="en">Archisurance</name>');
  await expect(dialog).toHaveCount(0);

  // The file imports through the library's Import, which recognises the format.
  await page.getByLabel('Import file…').setInputFiles({
    name: 'Insurance.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(text),
  });
  await expect(page).toHaveURL(/#\/models\/[^/]+$/, { timeout: 60_000 });
  const modelId = shownModel(page);
  try {
    expect(modelId).not.toBe(DEMO_MODEL);
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});

// It proves that the exports store nothing by the list of every model, which the other workers'
// imports change: it runs alone (#232).
test(
  "exports from the model tree's Export menu with the options kept for the next time",
  { tag: '@alone' },
  async ({ page, request }) => {
    const stored = async () =>
      ((await (await request.get('/api/models')).json()) as { items: { id: string }[] }).items
        .map((item) => item.id)
        .sort();
    const before = await stored();
    await page.goto(`/#/models/${DEMO_MODEL}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Export/ }).click();
    await page
      .getByRole('menu', { name: 'Export' })
      .getByRole('menuitem', { name: 'Model To Open Exchange File...' })
      // A click without moving the pointer, which would open the other submenu on its way.
      .dispatchEvent('click');

    const dialog = page.getByRole('dialog', { name: 'Export Model' });
    await dialog.getByRole('checkbox', { name: 'Include Folder Organization' }).uncheck();
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Save' }).click();
    const text = readFileSync(await (await downloading).path(), 'utf8');
    expect(text).not.toContain('<organizations>');

    // The dialog opens again with the option as it was left, as Archi keeps its preferences.
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Export/ }).click();
    await page
      .getByRole('menu', { name: 'Export' })
      .getByRole('menuitem', { name: 'Model To Open Exchange File...' })
      // A click without moving the pointer, which would open the other submenu on its way.
      .dispatchEvent('click');
    await expect(
      page.getByRole('dialog', { name: 'Export Model' }).getByRole('checkbox', {
        name: 'Include Folder Organization',
      }),
    ).not.toBeChecked();
    await page
      .getByRole('dialog', { name: 'Export Model' })
      .getByRole('button', { name: 'Cancel' })
      .click();

    // Nothing was stored by the exports: the same models as before.
    expect(await stored()).toEqual(before);
    expect(before).toContain(DEMO_MODEL);
  },
);

test('refuses an exchange file that fails the XSDs, with its problems', async ({
  page,
  request,
}) => {
  // Sample1's model is named "Test": no model of that name comes of the refused import.
  const before = await modelIdsNamed(request, 'Test');
  await page.goto('/');
  await page.getByLabel('Import file…').setInputFiles({
    name: 'Sample1.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(
      readFileSync(SAMPLE, 'utf8').replace('xsi:type="BusinessRole"', 'xsi:type="Nonsense"'),
    ),
  });
  const status = page.getByRole('status').filter({ hasText: 'The import of Sample1.xml failed' });
  await expect(status).toContainText('not valid against the XSDs of the Open Exchange format');
  await status.getByText('Problems in the file').click();
  await expect(status.getByRole('listitem').first()).toContainText('SchemaViolation');
  expect(await modelIdsNamed(request, 'Test')).toEqual(before);
});
