// The model library: the stored models, opening one, exporting it, and importing a file.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { DEMO_MODEL } from '../support.ts';

const KITCHEN_SINK = new URL(
  '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
  import.meta.url,
);

test('lists the models, opens one, and exports it as Archi saves it', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('link', { name: 'Open Archisurance' }).first();
  await expect(open).toBeVisible();

  const exportLink = page.locator(`a[href="/api/models/${DEMO_MODEL}/export"]`);
  const downloading = page.waitForEvent('download');
  await exportLink.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.archimate$/);
  const path = await download.path();
  expect(readFileSync(path, 'utf8')).toContain('<archimate:model');

  await page.locator(`a[href="#/models/${DEMO_MODEL}"]`).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  await page.getByRole('link', { name: 'All models' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'WebArchi' })).toBeVisible();
});

test('imports an .archimate file and opens the new model', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import .archimate file…').setInputFiles({
    name: 'kitchen-sink.saved.archimate',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(KITCHEN_SINK),
  });
  await expect(page).toHaveURL(/#\/models\/[^/]+$/, { timeout: 60_000 });
  await expect(
    page.getByRole('heading', { level: 1, name: 'WebArchi kitchen sink' }),
  ).toBeVisible();
});
