// The Properties Manager (iteration 15, workset 8): opened from the model tree's menu, a key renamed
// and another deleted across the model as one "Change Properties", undone as one; and the Properties
// tab of a group, which now edits its properties and opens the manager with Manage.... A value
// edited right after a key changed, before the panel has read the object again, meets no conflict
// with that own change (issue #365). On a copy of Archisurance that the test imports and deletes
// again.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  openModel,
  propertiesTab,
  selectClient,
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

/**
 * Holds the answers of the model's reads from now on until `release`: each read is sent to the
 * app-api at once, and its answer reaches the page only then, so that the panels show what they
 * read before. The event stream and the edits pass.
 */
async function holdReads(page: Page, modelId: string) {
  const released: (() => void)[] = [];
  let holding = true;
  const holds = () => holding;
  const reads = (url: URL) =>
    url.pathname.startsWith(`/api/models/${modelId}/`) && !url.pathname.endsWith('/events');
  await page.route(reads, async (route) => {
    if (!holds() || route.request().method() !== 'GET') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    // A read whose answer came after the release passes at once.
    await new Promise<void>((release) => {
      if (holds()) {
        released.push(release);
      } else {
        release();
      }
    });
    // The page may have given the read up meanwhile; then there is nothing to deliver.
    await route.fulfill({ response }).catch(() => undefined);
  });
  return {
    held: () => released.length,
    release: async () => {
      holding = false;
      for (const release of released.splice(0)) {
        release();
      }
      await page.unroute(reads);
    },
  };
}

test('edits a property right after a change of its key, before the panel reads it again, without a conflict', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const modelId = await importArchisurance(request);
  try {
    await withProperties(request, modelId);
    await openModel(page, modelId);
    // Client's Properties tab shows its property "Owner".
    await selectClient(page);
    await propertiesTab(page, 'Properties').click();
    const table = page.getByRole('table', { name: 'User properties' });
    await expect(table.getByRole('row').nth(1)).toHaveText('Ownervalue 0');

    // Manage... renames the key across the model; the reads after it are held.
    await page.getByRole('button', { name: 'Manage...', exact: true }).click();
    const manager = page.getByRole('dialog', { name: 'Properties Manager' });
    await manager.getByRole('textbox', { name: 'New Name of Owner' }).fill('Responsible');
    const reads = await holdReads(page, modelId);
    await manager.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('button', { name: 'Undo Change Properties' })).toBeVisible();
    await expect.poll(reads.held).toBeGreaterThan(0);

    // The table still shows the read before the change; its value is edited from there. The edit
    // expects the version of that read, which the own change of the key replaced.
    await expect(table.getByRole('row').nth(1)).toHaveText('Ownervalue 0');
    await table.getByRole('row').nth(1).getByRole('cell').last().dblclick();
    const value = page.getByRole('combobox', { name: 'Property value' });
    await value.fill('value new');
    await value.press('Enter');
    await expect(page.getByRole('button', { name: 'Undo Set Property Value' })).toBeEnabled();
    await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toHaveCount(0);

    // Stored: the key of the one edit and the value of the other.
    await reads.release();
    await expect(table.getByRole('row').nth(1)).toHaveText('Responsiblevalue new');
    const client = await request.get(`/api/models/${modelId}/concepts/1337`);
    expect(((await client.json()) as { properties: unknown }).properties).toEqual([
      { key: 'Responsible', value: 'value new' },
    ]);
  } finally {
    await deleteModel(request, modelId);
  }
});
