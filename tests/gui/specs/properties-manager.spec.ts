// The Properties Manager (iteration 15, workset 8): opened from the model tree's menu, a key renamed
// and another deleted across the model as one "Change Properties", undone as one; and the Properties
// tab of a group, which now edits its properties and opens the manager with Manage.... On a copy of
// Archisurance that the test imports and deletes again.

import { expect, test, type APIRequestContext } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  openModel,
  propertiesTab,
  treeRow,
  viewCanvas,
  MUTATION_HEADERS,
} from '../support.ts';

/** An actor and two roles of Archisurance (Client, Customer, Insurant). */
const CONCEPTS = ['1337', '521', '1368'];
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';

async function usage(request: APIRequestContext, modelId: string): Promise<Record<string, number>> {
  const response = await request.get(`/api/models/${modelId}/property-key-usage`);
  const items = ((await response.json()) as { items: { key: string; count: number }[] }).items;
  return Object.fromEntries(items.map(({ key, count }) => [key, count]));
}

/** Gives the concepts properties through the app-api: "Owner" twice, "Status" once. */
async function withProperties(request: APIRequestContext, modelId: string): Promise<void> {
  const operations = [];
  for (const [index, id] of CONCEPTS.entries()) {
    const concept = await request.get(`/api/models/${modelId}/concepts/${id}`);
    const { version } = (await concept.json()) as { version: string };
    operations.push({
      type: 'addProperty',
      target: { kind: 'concept', id },
      key: index < 2 ? 'Owner' : 'Status',
      value: `value ${String(index)}`,
      expected: version,
    });
  }
  const response = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: { operation: { type: 'compound', operations } },
  });
  expect(response.status()).toBe(200);
}

test('renames and deletes property keys across the model as one edit, and edits a group’s properties', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const modelId = await importArchisurance(request);
  try {
    await withProperties(request, modelId);
    await openModel(page, modelId);
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Properties Manager' }).click();
    const manager = page.getByRole('dialog', { name: 'Properties Manager' });
    const ok = manager.getByRole('button', { name: 'OK' });
    await expect(ok).toBeDisabled();
    const owner = manager.getByRole('textbox', { name: 'New Name of Owner' });
    await expect(owner.locator('xpath=ancestor::tr').getByRole('cell').last()).toHaveText('2');
    await owner.fill('Responsible');
    await manager
      .getByRole('textbox', { name: 'New Name of Status' })
      .locator('xpath=ancestor::tr')
      .getByRole('cell')
      .first()
      .click();
    await manager.getByRole('button', { name: 'Delete' }).click();
    await expect(manager.getByRole('textbox', { name: 'New Name of Status' })).toHaveCount(0);
    await ok.click();
    await expect(page.getByRole('button', { name: 'Undo Change Properties' })).toBeVisible();
    expect(await usage(request, modelId)).toEqual({ Responsible: 2 });
    await exportPassesTheChecker(request, modelId);

    await page.getByRole('button', { name: 'Undo Change Properties' }).click();
    await expect(page.getByRole('button', { name: 'Redo Change Properties' })).toBeVisible();
    expect(await usage(request, modelId)).toEqual({ Owner: 2, Status: 1 });

    // A group's Properties tab edits its own properties, and Manage... opens the manager.
    await page.goto(`/#/models/${modelId}/views/${VIEW}`);
    await viewCanvas(page, VIEW)
      .locator(`[data-id="${GROUP}"]`)
      .click({ position: { x: 200, y: 20 } });
    await propertiesTab(page, 'Properties').click();
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const key = page.getByRole('combobox', { name: 'Property name' });
    await key.fill('Theme');
    await key.press('Enter');
    await expect(page.getByRole('button', { name: /^Undo Set Property Name/ })).toBeEnabled();
    await expect.poll(async () => (await usage(request, modelId)).Theme).toBe(1);
    await page.getByRole('button', { name: 'Manage...', exact: true }).click();
    await expect(manager.getByRole('textbox', { name: 'New Name of Theme' })).toBeVisible();
    await manager.getByRole('button', { name: 'Cancel' }).click();
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
