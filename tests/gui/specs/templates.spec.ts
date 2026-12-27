// Templates (iteration 17, workset 12): "Save As Template..." in the model tree's menu with
// Archi's dialog and the thumbnails that the browser draws of every view, the gallery of "New
// Model From Template..." in the library with its key thumbnails and scrubbing, the template
// manager, and a new model from the template, which opens. On a copy of Archisurance that the test
// imports; the test deletes the copy, the template, and the new model again.
// And a template manager that saves while Escape is pressed again and again, also when the browser
// closes it, and in which a file chooser is left (#595).

import { expect, test, type APIRequestContext, type Route } from '../test.ts';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  MUTATION_HEADERS,
  openModel,
  treeRow,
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
    const box = await boxOf(item);
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2);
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

test('keeps Manage Templates and the gallery under it while it saves, however often Escape is pressed (#595)', async ({
  page,
  request,
}) => {
  const name = `GUI held template ${String(Date.now())}`;
  const model = await request.post('/api/models', { headers: MUTATION_HEADERS, data: { name } });
  expect(model.status()).toBe(201);
  const modelId = ((await model.json()) as { id: string }).id;
  try {
    const saved = await request.post('/api/templates', {
      headers: MUTATION_HEADERS,
      data: { modelId, name, description: 'Before', thumbnails: [] },
    });
    expect(saved.status()).toBe(201);
    const templateId = ((await saved.json()) as Template).id;

    await page.goto('/');
    await page.getByRole('button', { name: 'New Model From Template...' }).click();
    const gallery = page.getByRole('dialog', { name: 'New ArchiMate Model' });
    await gallery.getByRole('button', { name: 'Manage...' }).click();
    const manager = page.getByRole('dialog', { name: 'Manage Templates' });
    await manager.getByRole('option', { name }).click();
    await manager.getByRole('textbox', { name: 'Name:' }).fill(`${name} renamed`);

    // The first save is held until the test answers it.
    const held = new Promise<Route>((resolve) => {
      void page.route(`**/api/templates/${templateId}`, resolve, { times: 1 });
    });
    const closings = await manager.evaluateHandle((dialog) => {
      const counted = { closings: 0 };
      dialog.addEventListener('close', () => {
        counted.closings += 1;
      });
      return counted;
    });
    const pressEscape = async (times: number) => {
      for (let press = 0; press < times; press += 1) {
        await page.keyboard.press('Escape');
        await expect(manager).toBeVisible();
        await expect(gallery).toBeVisible();
      }
    };
    const ok = manager.getByRole('button', { name: 'OK' });
    await ok.click();
    const save = await held;
    await expect(ok).toBeDisabled();
    // The browser takes the focus from a button a moment after it is disabled. Until then, a press
    // would go to the button, and so be answered as one in a field is.
    await expect(page.locator('body')).toBeFocused();

    // Escape waits for the save, also while no control has the focus, as after OK, which can take it
    // no longer: the manager does not close, not even for a moment.
    await pressEscape(3);
    const description = manager.getByRole('textbox', { name: 'Description:' });
    await description.fill('After');
    await pressEscape(3);
    expect(await closings.evaluate((counted) => counted.closings)).toBe(0);

    // An Escape that the page does not get asks the browser itself to close the dialog, as back on an
    // Android phone does by the HTML standard. The page can prevent the first of those, or the first
    // two; Chromium closes the manager at the next ones, and later the gallery under it as well.
    await page.evaluate(() => {
      window.addEventListener(
        'keydown',
        (event) => {
          if (event.key === 'Escape') {
            event.stopImmediatePropagation();
          }
        },
        true,
      );
    });
    await pressEscape(6);
    await expect(description).toBeFocused();
    await expect(description).toHaveValue('After');
    expect(await closings.evaluate((counted) => counted.closings)).toBeGreaterThan(1);
    // The manager is on top, and takes what is typed.
    await description.press('End');
    await page.keyboard.type(' all');
    await expect(description).toHaveValue('After all');
    await manager.getByRole('option', { name: `${name} renamed` }).click();

    // Its failure is told, and OK saves the rest.
    await save.fulfill({ status: 503, json: { message: 'Held by the test' } });
    await expect(manager.getByRole('alert')).toContainText('Held by the test');
    await ok.click();
    await expect(manager).toHaveCount(0);
    await expect(gallery.getByRole('option', { name: `${name} renamed` })).toBeVisible();
    expect(await templatesNamed(request, name)).toMatchObject([
      { name: `${name} renamed`, description: 'After all' },
    ]);

    // A file chooser that is left, as headless Chromium leaves one that no test takes, cancels its
    // field alone: the manager stays with what was typed in it.
    await gallery.getByRole('button', { name: 'Manage...' }).click();
    await manager.getByRole('option', { name: `${name} renamed` }).click();
    await description.fill('Typed');
    const left = await manager.locator('input[type="file"]').evaluateHandle((input) => {
      const counted = { cancels: 0 };
      input.addEventListener('cancel', () => {
        counted.cancels += 1;
      });
      return counted;
    });
    await manager.getByRole('button', { name: 'Add Template...' }).click();
    await expect.poll(() => left.evaluate((counted) => counted.cancels)).toBe(1);
    await expect(manager).toBeVisible();
    await expect(description).toHaveValue('Typed');

    // With nothing under way, Escape ends the manager, whose button opens it again.
    await description.press('Escape');
    await expect(manager).toHaveCount(0);
    await gallery.getByRole('button', { name: 'Manage...' }).click();
    await expect(manager).toBeVisible();
  } finally {
    for (const template of await templatesNamed(request, name)) {
      const response = await request.delete(`/api/templates/${template.id}`, {
        headers: MUTATION_HEADERS,
      });
      expect(response.status()).toBe(204);
    }
    await deleteModel(request, modelId);
  }
});
