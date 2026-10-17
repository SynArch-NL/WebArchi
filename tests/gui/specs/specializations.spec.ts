// The Specializations Manager (iteration 15, workset 7): opened from the model tree's menu, a new
// specialization named and given an image file, applied as one "Change Specializations"; its image
// as its icon in the palette; given to an actor on the Main tab, whose " ... " opens the manager
// with its usage; and undone with the image. On a copy of Archisurance that the test imports and
// deletes again.

import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  openFolders,
  openModel,
  treeRow,
} from '../support.ts';

const LAYERED = '4056';
const PNG = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/img/img3.png',
  import.meta.url,
);

interface ProfileItem {
  readonly id: string;
  readonly name: string;
  readonly conceptType: string;
  readonly imagePath?: string;
  readonly usage: number;
}

async function profilesOf(request: APIRequestContext, modelId: string): Promise<ProfileItem[]> {
  const response = await request.get(`/api/models/${modelId}/profiles`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { items: ProfileItem[] }).items;
}

async function imageCount(request: APIRequestContext, modelId: string): Promise<number> {
  const response = await request.get(`/api/models/${modelId}/images`);
  return ((await response.json()) as { items: unknown[] }).items.length;
}

test('manages a specialization with an image, gives it to an actor, and undoes it all', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const modelId = await importArchisurance(request);
  try {
    await openModel(page, modelId);
    // Archi's Tools menu has the manager; WebArchi has it in the model tree's menu.
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Specializations Manager' }).click();
    const manager = page.getByRole('dialog', { name: 'Specializations Manager' });
    await expect(
      manager.getByText("Create and Edit Specializations in 'Archisurance'."),
    ).toBeVisible();

    await manager.getByRole('button', { name: 'New' }).click();
    const name = manager.getByRole('textbox', { name: 'Name of Specialization 1' });
    await expect(name).toBeFocused();
    await name.fill('Customer');
    await name.press('Enter');
    await expect(manager.getByRole('combobox', { name: 'Restricted To of Customer' })).toHaveValue(
      'BusinessActor',
    );
    // Image... ▸ Choose Image...: a file from the gallery, shown in the preview.
    await manager.getByRole('button', { name: 'Image menu' }).click();
    await page.getByRole('menuitem', { name: 'Choose Image...' }).click();
    const gallery = page.getByRole('dialog', { name: 'My Images' });
    await gallery.getByLabel('Open from File...').setInputFiles({
      name: 'customer.png',
      mimeType: 'image/png',
      buffer: readFileSync(PNG),
    });
    await expect(gallery).toBeHidden();
    await expect(manager.getByRole('img', { name: 'Preview' }).locator('img')).toHaveCount(1);
    await manager.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('button', { name: 'Undo Change Specializations' })).toBeVisible();
    const [created] = await profilesOf(request, modelId);
    expect(created).toMatchObject({ name: 'Customer', conceptType: 'BusinessActor', usage: 0 });
    expect(created?.imagePath).toMatch(/^images\/_.{22}\.png$/);
    expect(await imageCount(request, modelId)).toBe(1);

    // The palette of a view offers it, with its image as its icon.
    await page.goto(`/#/models/${modelId}/views/${LAYERED}`);
    const palette = page.getByRole('complementary', { name: 'Palette' });
    const entry = palette.getByRole('group', { name: 'Specializations' }).getByRole('button', {
      name: 'Customer',
    });
    await expect(entry.locator('img[data-specialization-icon]')).toHaveCount(1);

    // Client takes it on the Main tab; " ... " opens the manager with its usage.
    await openFolders(page, ['Business', 2], ['Actors', 3]);
    await treeRow(page, 'Client', 4).click();
    const properties = page.getByRole('tabpanel', { name: 'Properties' });
    await properties.getByRole('combobox', { name: 'Specialization:' }).selectOption({
      label: 'Customer',
    });
    await expect(page.getByRole('button', { name: 'Undo Set Specialization' })).toBeVisible();
    await properties.getByRole('button', { name: 'Open Specializations Manager...' }).click();
    await expect(
      manager.getByRole('combobox', { name: 'Restricted To of Customer' }),
    ).toBeDisabled();
    const row = manager
      .getByRole('textbox', { name: 'Name of Customer' })
      .locator('xpath=ancestor::tr');
    await expect(row.getByRole('cell').last()).toHaveText('1');
    await manager.getByRole('button', { name: 'Cancel' }).click();
    await expect(manager).toBeHidden();
    await exportPassesTheChecker(request, modelId);

    // Two undos take the specialization from Client and then the specialization with its image.
    await page.getByRole('button', { name: 'Undo Set Specialization' }).click();
    await page.getByRole('button', { name: 'Undo Change Specializations' }).click();
    await expect(page.getByRole('button', { name: 'Redo Change Specializations' })).toBeVisible();
    expect(await profilesOf(request, modelId)).toEqual([]);
    expect(await imageCount(request, modelId)).toBe(0);
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
