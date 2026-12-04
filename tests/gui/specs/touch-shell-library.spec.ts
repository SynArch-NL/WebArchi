// The models, exchange, and templates of the touch shell (#177, touch-shell-plan §2.7), in the
// projects of a phone, a tablet, and a PC with touch:
// - the system status below the list; New Empty Model from the library's `+`, which opens at its
//   view with its name chosen in its sheet, renamed there, and deleted from its `⋯` in the library
//   after the question;
// - a copy of Archisurance exported from its `⋯` as an .archimate file, an Open Exchange file, and
//   CSV files, the first two imported back by Import File… as new models; Import Another Model…
//   and Import CSV Data… from the open model's `⋯`, with the Status Log;
// - Save As Template… from the open model's `⋯`, and New Model From Template… from the library's
//   `+` with the template.
// The copies, the models made from them, and the template are deleted again; the exports of the
// models that the flows changed pass Archi's checker.

import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  MUTATION_HEADERS,
} from '../support.ts';

const LAYERED = '4056';
const IMPORTER_TEST = new URL(
  '../../../archi-master/tests/com.archimatetool.modelimporter.tests/testdata/test.archimate',
  import.meta.url,
);
const CSV_DATA = new URL(
  '../../../archi-master/tests/com.archimatetool.csv.tests/testdata/',
  import.meta.url,
);

/** The models that a test made, deleted after it. */
const made: string[] = [];

test.beforeEach(async ({ page }) => {
  // The browser remembers the touch shell, as after a switch, and Archi's defaults of the dialogs.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
    for (const key of ['webarchi.exchangeExport', 'webarchi.csvExport', 'webarchi.modelImport']) {
      window.localStorage.removeItem(key);
    }
  });
});

test.afterEach(async ({ request }) => {
  for (const modelId of made.splice(0)) {
    await deleteModel(request, modelId);
  }
});

/** The action of a menu, which a phone shows as a sheet. */
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

/** The model that the page shows, from its URL. */
function shownModel(page: Page): string {
  return decodeURIComponent(new URL(page.url()).hash.split('/')[2] ?? '');
}

/** The `⋯` of a model's row in the library. */
function actionsOf(page: Page, modelId: string, name: string) {
  return page
    .getByRole('listitem')
    .filter({ has: page.locator(`a[href="#/models/${modelId}"]`) })
    .getByRole('button', { name: `Actions of ${name}`, exact: true });
}

/** The name of a model as stored. */
async function nameOf(request: APIRequestContext, modelId: string): Promise<string> {
  const answer = await request.get(`/api/models/${modelId}`);
  return ((await answer.json()) as { name: string }).name;
}

/** Imports a file through the library's `+`, and answers the new model, which opens. */
async function importFile(page: Page, name: string, buffer: Buffer): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: 'New Model', exact: true }).tap();
  // The menu entry opens the device's file picker for the hidden field, which takes the file.
  const choosing = page.waitForEvent('filechooser');
  await menuItem(page, 'Import File…').tap();
  await (await choosing).setFiles({ name, mimeType: 'application/octet-stream', buffer });
  await expect(page).toHaveURL(/#\/models\/[^/]+$/, { timeout: 60_000 });
  const modelId = shownModel(page);
  made.push(modelId);
  return modelId;
}

/** Chooses an entry of the open model's `⋯`. */
async function more(page: Page, name: string) {
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await menuItem(page, name).tap();
}

test('creates a model, names it in its sheet, and deletes it from the library', async ({
  page,
  request,
}) => {
  const name = `Touch model ${String(Date.now())}`;
  await page.goto('/');
  // The system status of the app-api and HealthyData, below the list: both run.
  const status = page.getByRole('region', { name: 'System status' });
  await expect(status).toContainText('App API');
  await expect(status).toContainText('HealthyData');
  await expect(status).toContainText(/Reachable in [\d.]+ ms/);
  await expect(status.getByText('Running', { exact: true })).toBeVisible();
  await expect(status).toContainText('webarchi-app-api, revision ');
  await page.getByRole('button', { name: 'New Model', exact: true }).tap();
  await menuItem(page, 'New Empty Model').tap();
  // The new model opens at its view, with its name chosen in its sheet to type over.
  await expect(page).toHaveURL(/#\/models\/[^/]+\/views\/[^/]+$/, { timeout: 60_000 });
  const modelId = shownModel(page);
  made.push(modelId);
  const field = page.getByRole('textbox', { name: 'Name', exact: true });
  await expect(field).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect.poll(() => nameOf(request, modelId)).toBe(name);

  // Delete in the model's `⋯` in the library asks first.
  await page.goto('/');
  await actionsOf(page, modelId, name).tap();
  await menuItem(page, 'Delete Model…').tap();
  const question = page.getByRole('dialog', { name: 'Delete Model' });
  await expect(question).toContainText(name);
  await question.getByRole('button', { name: 'Yes' }).tap();
  await expect(page.locator(`a[href="#/models/${modelId}"]`)).toHaveCount(0, { timeout: 60_000 });
  expect((await request.get(`/api/models/${modelId}`)).status()).toBe(404);
  made.splice(made.indexOf(modelId), 1);
});

test('exports a model in each format, imports the files, and imports into the open model', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const modelId = await importArchisurance(request);
  made.push(modelId);
  await page.goto('/');
  const actions = actionsOf(page, modelId, 'Archisurance');

  // The .archimate file, saved at once.
  await actions.tap();
  let downloading = page.waitForEvent('download');
  await menuItem(page, 'Export Model File (.archimate)').tap();
  const archimate = readFileSync(await (await downloading).path());
  expect(archimate.toString('utf8')).toContain('<archimate:model');

  // The Open Exchange file, with its dialog's options.
  await actions.tap();
  await menuItem(page, 'Export to Open Exchange File…').tap();
  const exchange = page.getByRole('dialog', { name: 'Export Model' });
  await expect(exchange.getByRole('textbox', { name: 'File:' })).toHaveValue('Archisurance.xml');
  downloading = page.waitForEvent('download');
  await exchange.getByRole('button', { name: 'Save' }).tap();
  const xml = readFileSync(await (await downloading).path());
  expect(xml.toString('utf8')).toContain(
    '<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"',
  );
  await expect(exchange).toHaveCount(0);

  // The CSV files, in one zip.
  await actions.tap();
  await menuItem(page, 'Export to CSV…').tap();
  const csv = page.getByRole('dialog', { name: 'Export Model to CSV files' });
  downloading = page.waitForEvent('download');
  await csv.getByRole('button', { name: 'Save' }).tap();
  const zip = readFileSync(await (await downloading).path());
  expect([zip[0], zip[1]]).toEqual([0x50, 0x4b]);
  await expect(csv).toHaveCount(0);

  // The .archimate file and the Open Exchange file import as new models.
  for (const [file, buffer] of [
    ['Archisurance.archimate', archimate],
    ['Archisurance.xml', xml],
  ] as const) {
    const imported = await importFile(page, file, buffer);
    expect(await nameOf(request, imported)).toBe('Archisurance');
    await exportPassesTheChecker(request, imported);
  }

  // Another model into the open model, with the Status Log.
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${LAYERED}`);
  await expect(page.locator(`[data-view="${LAYERED}"] > div > svg`)).toBeVisible();
  await more(page, 'Import Another Model…');
  const another = page.getByRole('dialog', { name: 'Import Model' });
  await another.locator('input[type="file"]').setInputFiles({
    name: 'test.archimate',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(IMPORTER_TEST),
  });
  await another.getByRole('button', { name: 'Import' }).tap();
  const log = page.getByRole('log', { name: 'Status Log' });
  await expect(log).toContainText("[Info] Folder added: 'Folder1'", { timeout: 60_000 });
  await another.getByRole('button', { name: 'Close' }).tap();
  await expect(another).toHaveCount(0);

  // CSV data into the open model: its model row renames the model.
  await more(page, 'Import CSV Data…');
  const data = page.getByRole('dialog', { name: 'Import CSV' });
  await data.locator('input[type="file"]').setInputFiles(
    ['test1-elements.csv', 'test1-relations.csv', 'test1-properties.csv'].map((name) => ({
      name,
      mimeType: 'text/csv',
      buffer: readFileSync(new URL(name, CSV_DATA)),
    })),
  );
  await data.getByRole('button', { name: 'Import' }).tap();
  await expect.poll(() => nameOf(request, modelId), { timeout: 60_000 }).toBe('Test Model');
  await exportPassesTheChecker(request, modelId);
});

test('saves a model as a template, and creates a model from it', async ({ page, request }) => {
  test.setTimeout(240_000);
  const prefix = `Touch template ${String(Date.now())}`;
  const modelId = await importArchisurance(request);
  made.push(modelId);
  try {
    await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${LAYERED}`);
    await expect(page.locator(`[data-view="${LAYERED}"] > div > svg`)).toBeVisible();
    await more(page, 'Save As Template…');
    const save = page.getByRole('dialog', { name: 'Save Model As Template' });
    await save.getByRole('textbox', { name: 'Name:' }).fill(prefix);
    await save.getByRole('button', { name: 'Save' }).tap();
    await expect(save).toHaveCount(0, { timeout: 180_000 });

    await page.goto('/');
    await page.getByRole('button', { name: 'New Model', exact: true }).tap();
    await menuItem(page, 'New Model From Template…').tap();
    const gallery = page.getByRole('dialog', { name: 'New ArchiMate Model' });
    await gallery.getByRole('option', { name: prefix }).tap();
    await gallery.getByRole('button', { name: 'Create' }).tap();
    // The new model opens at its view, with its name chosen in its sheet.
    await expect(page).toHaveURL(/#\/models\/[^/]+\/views\/[^/]+$/, { timeout: 60_000 });
    const created = shownModel(page);
    made.push(created);
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
    await exportPassesTheChecker(request, created);
  } finally {
    const answer = await request.get('/api/templates');
    const templates = ((await answer.json()) as { items: { id: string; name: string }[] }).items;
    for (const template of templates.filter((each) => each.name.startsWith(prefix))) {
      const deleted = await request.delete(`/api/templates/${template.id}`, {
        headers: MUTATION_HEADERS,
      });
      expect(deleted.status()).toBe(204);
    }
  }
});
