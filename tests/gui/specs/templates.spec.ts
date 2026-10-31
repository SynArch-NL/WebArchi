// Templates (iteration 17, workset 12): "Save As Template..." in the model tree's menu with
// Archi's dialog and the thumbnails that the browser draws of every view, the gallery of "New
// Model From Template..." in the library with its key thumbnails and scrubbing, the template
// manager, and a new model from the template, which opens. On a copy of Archisurance that the test
// imports; the test deletes the copy, the template, and the new model again.

import { expect, test, type APIRequestContext } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  openModel,
  treeRow,
  MUTATION_HEADERS,
} from '../support.ts';

interface Template {
  id: string;
  name: string;
  thumbnails: number[];
  keyThumbnail?: number;
}

async function templatesNamed(request: APIRequestContext, prefix: string): Promise<Template[]> {
  const response = await request.get('/api/templates');
  expect(response.status()).toBe(200);
  return ((await response.json()) as { items: Template[] }).items.filter((item) =>
    item.name.startsWith(prefix),
  );
}

test('saves a model as a template with thumbnails, and creates a model from it', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const prefix = `GUI template ${String(Date.now())}`;
  const modelId = await importArchisurance(request);
  let created: string | undefined;
  try {
    await openModel(page, modelId);
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Save As Template...' }).click();

    const dialog = page.getByRole('dialog', { name: 'Save Model As Template' });
    await expect(dialog.getByRole('textbox', { name: 'Name:' })).toHaveValue('Archisurance');
    const views = dialog.getByRole('listbox', { name: 'Key thumbnail:' });
    await expect(views.getByRole('option')).toHaveCount(17);
    await expect(views.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
    // The preview of the key view.
    await expect(dialog.getByRole('img', { name: 'Preview of the key thumbnail' })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Name:' }).fill('');
    await expect(dialog.getByText('Provide a template name')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'Name:' }).fill(prefix);
    await views.getByRole('option').nth(2).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 120_000 });

    // Every view drawn, the key view first, each at most 512 pixels.
    const [template] = await templatesNamed(request, prefix);
    expect(template?.thumbnails).toEqual(Array.from({ length: 17 }, (_, index) => index + 1));
    expect(template?.keyThumbnail).toBe(1);

    await page.goto('/');
    await page.getByRole('button', { name: 'New Model From Template...' }).click();
    const gallery = page.getByRole('dialog', { name: 'New ArchiMate Model' });
    const item = gallery.getByRole('option', { name: prefix });
    await expect(item).toBeVisible();
    await item.click();
    await expect(gallery.getByText(prefix, { exact: true }).last()).toBeVisible();
    const size = await item.locator('img').evaluate(async (element) => {
      const image = element as HTMLImageElement;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    expect(Math.max(...size)).toBeLessThanOrEqual(512);
    expect(Math.min(...size)).toBeGreaterThan(0);
    // Moving the pointer to the right shows the next thumbnail: the click left it in the middle.
    const box = await item.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2);
    }
    await expect(item.locator('img')).toHaveAttribute(
      'src',
      `/api/templates/${template?.id ?? ''}/thumbnails/2`,
    );

    // The manager renames the template on OK.
    await gallery.getByRole('button', { name: 'Manage...' }).click();
    const manager = page.getByRole('dialog', { name: 'Manage Templates' });
    await manager.getByRole('option', { name: prefix }).click();
    await manager.getByRole('textbox', { name: 'Name:' }).fill(`${prefix} renamed`);
    await manager.getByRole('button', { name: 'OK' }).click();
    await expect(manager).toHaveCount(0);
    const renamed = gallery.getByRole('option', { name: `${prefix} renamed` });
    await expect(renamed).toBeVisible();

    // A double click creates the model, which opens.
    await renamed.dblclick();
    await expect(page.getByRole('heading', { level: 1, name: '(new) Archisurance' })).toBeVisible({
      timeout: 60_000,
    });
    created = decodeURIComponent(new URL(page.url()).hash.replace('#/models/', ''));
    await exportPassesTheChecker(request, created);
  } finally {
    for (const template of await templatesNamed(request, prefix)) {
      const response = await request.delete(`/api/templates/${template.id}`, {
        headers: MUTATION_HEADERS,
      });
      expect(response.status()).toBe(204);
    }
    if (created !== undefined) {
      await deleteModel(request, created);
    }
    await deleteModel(request, modelId);
  }
});
