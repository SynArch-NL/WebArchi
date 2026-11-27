// The model library: the stored models, opening one, exporting it, and importing a file.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { MUTATION_HEADERS, DEMO_MODEL, deleteModel } from '../support.ts';

const KITCHEN_SINK = new URL(
  '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
  import.meta.url,
);

test('lists the models, opens one, and exports it as Archi saves it', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('link', { name: 'Open Archisurance' }).first();
  await expect(open).toBeVisible();

  // Export is a menu of the formats; the .archimate file is the one that Archi saves.
  await page
    .getByRole('row')
    .filter({ has: page.locator(`a[href="#/models/${DEMO_MODEL}"]`) })
    .getByRole('button', { name: 'Export Archisurance' })
    .click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Model File (.archimate)' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.archimate$/);
  const path = await download.path();
  expect(readFileSync(path, 'utf8')).toContain('<archimate:model');

  await page.locator(`a[href="#/models/${DEMO_MODEL}"]`).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  await page.getByRole('link', { name: 'All models' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'WebArchi' })).toBeVisible();
});

test('imports an .archimate file and opens the new model', async ({ page, request }) => {
  await page.goto('/');
  await page.getByLabel('Import file…').setInputFiles({
    name: 'kitchen-sink.saved.archimate',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(KITCHEN_SINK),
  });
  await expect(page).toHaveURL(/#\/models\/[^/]+$/, { timeout: 60_000 });
  // The imported model is deleted again, so that every run does not leave a copy behind.
  const modelId = decodeURIComponent(new URL(page.url()).hash.split('/')[2] ?? '');
  try {
    await expect(
      page.getByRole('heading', { level: 1, name: 'WebArchi kitchen sink' }),
    ).toBeVisible();
  } finally {
    await deleteModel(request, modelId);
  }
});

test('creates an empty model, renames it in its workbench, and deletes it from the library', async ({
  page,
  request,
}) => {
  const name = `Created by the GUI tests ${String(Date.now())}`;
  /** The model this flow created, which a failure leaves behind. */
  let created: string | undefined;
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'New Empty Model' }).click();
    await expect(page).toHaveURL(/#\/models\/[^/]+$/);
    created = decodeURIComponent(page.url().split('#/models/')[1] ?? '');
    // The model is renamed in the tree at once, and its Default View opens behind the tree.
    const field = page.getByRole('textbox', { name: 'New name' });
    await expect(field).toHaveValue('(new model)');
    await field.fill(name);
    await field.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(
      page.locator('.dv-default-tab-content').filter({ hasText: 'Default View' }),
    ).toHaveCount(1);

    await page.getByRole('link', { name: 'All models' }).click();
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete Model' });
    await expect(dialog).toContainText('This cannot be undone.');
    await dialog.getByRole('button', { name: 'Yes' }).click();
    await expect(page.getByRole('link', { name: `Open ${name}` })).toHaveCount(0);
  } finally {
    // A model left behind by a failure is deleted, so that the smoke stack keeps few models: this
    // flow's own, and not another's "(new model)", which a parallel flow may be naming (#232).
    const response = await request.get('/api/models');
    const { items } = (await response.json()) as { items: { id: string; name: string }[] };
    for (const model of items.filter((each) => each.id === created || each.name === name)) {
      await request.delete(`/api/models/${model.id}`, { headers: MUTATION_HEADERS });
    }
  }
});
