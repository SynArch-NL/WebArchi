// Images in the GUI (iteration 15, workset 6): an image file from the gallery's "Open from File..."
// shown on a group as one edit, undone with the image and redone; the same file again keeps the
// image that the model holds; the image removed from the group and then deleted in the gallery; and
// the export through Archi's checker. On a copy of Archisurance that the test imports and deletes.

import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext } from '@playwright/test';

import { deleteModel, exportPassesTheChecker, importArchisurance, viewCanvas } from '../support.ts';

/** Archisurance's Goal and Principle View, and its group "Products & Services Goals". */
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';

const PNG = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/img/img2.png',
  import.meta.url,
);

interface ImageItem {
  readonly path: string;
  readonly used: boolean;
}

async function imagesOf(request: APIRequestContext, modelId: string): Promise<ImageItem[]> {
  const response = await request.get(`/api/models/${modelId}/images`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { items: ImageItem[] }).items;
}

async function groupImage(request: APIRequestContext, modelId: string): Promise<unknown> {
  const response = await request.get(`/api/models/${modelId}/views/${VIEW}`);
  const content = (await response.json()) as { view: { children: Record<string, unknown>[] } };
  return content.view.children.find((child) => child.id === GROUP)?.imagePath;
}

test('adds an image file to a group as one edit, undoes it with the image, and deletes an unused image', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const modelId = await importArchisurance(request);
  try {
    await page.goto(`/#/models/${modelId}/views/${VIEW}`);
    const canvas = viewCanvas(page, VIEW);
    const properties = page.getByRole('tabpanel', { name: 'Properties' });
    await canvas.locator(`[data-id="${GROUP}"]`).click({ position: { x: 200, y: 20 } });
    await properties.getByRole('tab', { name: 'Image' }).click();

    // "Open from File..." in the gallery: the file is added with the setting of the image.
    await properties.getByRole('button', { name: 'Choose an image' }).click();
    const gallery = page.getByRole('dialog', { name: 'My Images' });
    await expect(
      gallery.getByRole('listbox', { name: 'Select' }).getByRole('option').last(),
    ).toHaveText('Open from File...');
    await gallery.getByLabel('Open from File...').setInputFiles({
      name: 'Products.PNG',
      mimeType: 'image/png',
      buffer: readFileSync(PNG),
    });
    await expect(page.getByRole('button', { name: 'Undo Set Image' })).toBeVisible();
    await expect(gallery).toBeHidden();
    const [added] = await imagesOf(request, modelId);
    expect(added).toMatchObject({ used: true });
    expect(added?.path).toMatch(/^images\/_[A-Za-z0-9_-]{22}\.png$/);
    expect(await groupImage(request, modelId)).toBe(added?.path);
    // The figure shows it, and so does the preview.
    await expect(canvas.locator(`[data-id="${GROUP}"] image`)).toHaveCount(1);
    await expect(properties.getByTestId('image-preview').locator('img')).toHaveCount(1);

    // One undo takes the image away with the setting; the redo brings both back.
    await page.getByRole('button', { name: 'Undo Set Image' }).click();
    await expect(page.getByRole('button', { name: 'Redo Set Image' })).toBeVisible();
    expect(await imagesOf(request, modelId)).toEqual([]);
    expect(await groupImage(request, modelId)).toBeUndefined();
    await page.getByRole('button', { name: 'Redo Set Image' }).click();
    await expect(page.getByRole('button', { name: 'Undo Set Image' })).toBeVisible();
    expect(await groupImage(request, modelId)).toBe(added?.path);

    // The same file once more keeps the image that the model holds.
    await properties.getByRole('button', { name: 'Choose an image' }).click();
    await gallery.getByLabel('Open from File...').setInputFiles({
      name: 'Again.png',
      mimeType: 'image/png',
      buffer: readFileSync(PNG),
    });
    await expect(gallery).toBeHidden();
    expect(await imagesOf(request, modelId)).toHaveLength(1);

    await exportPassesTheChecker(request, modelId);

    // Removed from the group, the image is unused, and the gallery deletes it.
    await properties.getByRole('button', { name: 'Image menu' }).click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Remove Image' }).click();
    await expect(page.getByRole('button', { name: 'Undo Clear Image' })).toBeVisible();
    await properties.getByRole('button', { name: 'Choose an image' }).click();
    const unused = gallery.getByRole('option', { name: `${String(added?.path)} (not used)` });
    await unused.click();
    await gallery.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('button', { name: 'Undo Delete Image' })).toBeVisible();
    await expect(unused).toBeHidden();
    expect(await imagesOf(request, modelId)).toEqual([]);
    await gallery.getByRole('button', { name: 'Cancel' }).click();
    await exportPassesTheChecker(request, modelId);
  } finally {
    await deleteModel(request, modelId);
  }
});
