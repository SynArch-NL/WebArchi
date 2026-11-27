// The results of the import's checks (iteration 16, workset 6): a file that Archi's model checker
// refuses shows Archi's "Error in model" with the model's name and its problems, and stores
// nothing; a model saved by a later version of Archi is imported with its warning, shown before
// the model opens. The accepted model is deleted again.

import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { deleteModel, modelIdsNamed } from '../support.ts';

const EDGE_CASES = new URL(
  '../../../packages/archimate-io/test/fixtures/archi-5.5/edge-cases.archimate',
  import.meta.url,
);

const LATER = `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Later Model" id="later-model" version="99.0.0">
  <folder name="Business" id="later-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="later-actor"/>
  </folder>
</archimate:model>
`;

test("shows Archi's Error in model for a refused import, and the warnings of an accepted one", async ({
  page,
  request,
}) => {
  // No model of the refused file's name comes of its import.
  const refused = `Probe & <1> "q" 'a' é ☕ 𝄞`;
  const before = await modelIdsNamed(request, refused);
  await page.goto('/');
  const input = page.getByLabel('Import file…');

  await input.setInputFiles({
    name: 'edge-cases.archimate',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(EDGE_CASES),
  });
  const error = page.getByRole('dialog', { name: 'Error in model' });
  await expect(error).toBeVisible();
  await expect(error).toContainText(`There was an error in model: Probe & <1> "q" 'a' é ☕ 𝄞`);
  expect(await error.getByRole('listitem').count()).toBeGreaterThan(0);
  await error.getByRole('button', { name: 'OK' }).click();
  await expect(error).toBeHidden();
  expect(await modelIdsNamed(request, refused)).toEqual(before);

  await input.setInputFiles({
    name: 'later.archimate',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(LATER),
  });
  const warnings = page.getByRole('dialog', { name: 'Imported with warnings' });
  await expect(warnings).toBeVisible();
  await expect(warnings).toContainText('later.archimate was opened as Archi opens it');
  await expect(warnings.getByRole('listitem')).toContainText(['99.0.0']);
  await warnings.getByRole('button', { name: 'Open Model' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Later Model' })).toBeVisible();
  const modelId = decodeURIComponent(new URL(page.url()).hash.replace(/^#\/models\//, ''));
  await deleteModel(request, modelId);
});
