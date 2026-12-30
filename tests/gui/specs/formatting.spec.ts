// Formatting in a view (iteration 13): the Appearance tab of the properties formats the selected
// objects as Archi's property sections do, one command per edit, which the view draws at once and
// Undo takes back; a selection of several objects is formatted as one; what is typed in a field of the
// panel applies to its object at a press on another figure, and not as someone else deletes the object
// (#571); the direct editor shows a label in its figure's font. On a copy of Archisurance that each
// test imports and deletes again, never on the demo model; the export of the formatted model passes
// Archi's checker.

import { readFileSync } from 'node:fs';

import { expect, test, type APIRequestContext, type Page } from '../test.ts';

import { dragsTheViewFrom } from '../move-view.ts';
import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  keepsTheStoredStyle,
  MUTATION_HEADERS,
  openModel,
  openSubmenu,
  rulesRead,
  treeRow,
  viewCanvas,
  viewRoot,
} from '../support.ts';

const LAYERED = '4056';
/** The objects of Client and Insurant in the Layered View. */
const CLIENT = '4071';
const INSURANT = '4072';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

/** A component of the Layered View as the view read model answers it. */
async function stored(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
  expect(response.ok()).toBe(true);
  const content = (await response.json()) as { view: Record<string, unknown> };
  let found: Record<string, unknown> | undefined;
  const visit = (object: Record<string, unknown>) => {
    for (const name of ['children', 'sourceConnections']) {
      for (const child of (object[name] as Record<string, unknown>[] | undefined) ?? []) {
        if (child.id === id) {
          found = child;
        }
        visit(child);
      }
    }
  };
  visit(content.view);
  return found ?? {};
}

const featureOf = (object: Record<string, unknown>, name: string) =>
  (object.features as { name: string; value: string }[] | undefined)?.find(
    (feature) => feature.name === name,
  )?.value;

/** The Appearance tab of the properties panel. */
async function appearance(page: Page) {
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await properties.getByRole('tab', { name: 'Appearance' }).click();
  return properties;
}

test('formats an object in the Appearance tab, drawn at once and undone', async ({
  page,
  request,
}) => {
  await figure(page, LAYERED, 'Client').click();
  const properties = await appearance(page);

  await keepsTheStoredStyle(page, {
    opacity: properties.getByRole('spinbutton', { name: 'Fill Opacity' }),
    colour: properties.getByLabel('Choose Fill Colour'),
  });

  // The fill colour, from the colour picker: the figure is drawn in it.
  await properties.getByLabel('Choose Fill Colour').fill('#123456');
  await expect(page.getByRole('button', { name: 'Undo Change Fill Colour' })).toBeVisible();
  await expect(
    viewCanvas(page, LAYERED).locator(`[data-id="${CLIENT}"] [fill="#123456"]`).first(),
  ).toBeAttached();
  expect((await stored(request, CLIENT)).fillColor).toBe('#123456');

  // The gradient, the line's own colour, the alignment, and the font with its colour.
  await properties.getByRole('combobox', { name: 'Gradient' }).selectOption('3');
  await expect(page.getByRole('button', { name: 'Undo Gradient' })).toBeVisible();
  await properties.getByRole('button', { name: 'Line Colour menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Derive from fill colour' }).click();
  await expect(page.getByRole('button', { name: 'Undo Derive line colour' })).toBeVisible();
  await expect(properties.getByLabel('Choose Line Colour')).toBeEnabled();
  await properties
    .getByRole('group', { name: 'Text Alignment' })
    .getByRole('button', { name: 'Left' })
    .click();
  await expect(page.getByRole('button', { name: 'Undo Change Text Alignment' })).toBeVisible();
  await properties.getByRole('button', { name: 'Choose the font' }).click();
  const dialog = page.getByRole('dialog', { name: 'Font' });
  await dialog.getByLabel('Font:').fill('Arial');
  await dialog.getByLabel('Size:').fill('11');
  await dialog.getByLabel('Bold').check();
  await dialog.getByLabel('Colour:').fill('#00008b');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: 'Undo Change Font' })).toBeVisible();
  await expect(properties.getByRole('button', { name: 'Choose the font' })).toHaveText(
    'Arial 11 Bold',
  );
  const formatted = await stored(request, CLIENT);
  expect(formatted).toMatchObject({
    fillColor: '#123456',
    textAlignment: 1,
    font: '1|Arial|11.0|1|',
    fontColor: '#00008b',
  });
  expect(featureOf(formatted, 'gradient')).toBe('3');
  expect(featureOf(formatted, 'deriveElementLineColor')).toBe('false');

  // The direct editor shows the label in the figure's font: Rename in the figure's menu.
  await figure(page, LAYERED, 'Client').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const editor = page.getByRole('textbox', { name: 'Label', exact: true });
  await expect(editor).toBeVisible();
  expect(await editor.evaluate((element) => getComputedStyle(element).fontFamily)).toContain(
    'Arial',
  );
  expect(await editor.evaluate((element) => getComputedStyle(element).fontWeight)).toBe('700');
  await page.keyboard.press('Escape');

  // The model with the formats exports as a file that Archi's checker accepts.
  await exportPassesTheChecker(request, modelId);

  // Each edit is one command: five undos bring the object back.
  for (const label of [
    'Change Font',
    'Change Text Alignment',
    'Derive line colour',
    'Gradient',
    'Change Fill Colour',
  ]) {
    await page.getByRole('button', { name: `Undo ${label}` }).click();
  }
  await expect(page.getByRole('button', { name: 'Redo Change Fill Colour' })).toBeVisible();
  const undone = await stored(request, CLIENT);
  expect(undone.fillColor).toBe('#ff8080');
  expect(undone.font).toBeUndefined();
  expect(featureOf(undone, 'gradient')).toBeUndefined();
});

test('applies what is typed in the panel to its object at a press on another figure (#571)', async ({
  page,
  request,
}) => {
  // The press changes the selection, and with it the panel, before the field loses the focus.
  await figure(page, LAYERED, 'Client').click();
  const properties = await appearance(page);
  const opacity = properties.getByRole('spinbutton', { name: 'Fill Opacity' });
  await opacity.fill('100');
  await figure(page, LAYERED, 'Insurant').click();
  await expect(page.getByRole('heading', { name: 'Insurant (Business Role)' })).toBeVisible();
  await expect(opacity).toHaveValue('255');
  await expect(page.getByRole('button', { name: 'Undo Change Opacity' })).toBeVisible();
  expect((await stored(request, CLIENT)).alpha).toBe(100);
  expect((await stored(request, INSURANT)).alpha ?? 255).toBe(255);

  await properties.getByRole('tab', { name: 'Main' }).click();
  const name = properties.getByRole('textbox', { name: 'Name:' });
  await expect(name).toHaveValue('Insurant');
  await name.fill('Policyholder');
  await figure(page, LAYERED, 'Client').click();
  await expect(name).toHaveValue('Client');
  await expect(figure(page, LAYERED, 'Policyholder')).toBeVisible();

  // Each was made once: one undo takes each back.
  await page.getByRole('button', { name: 'Undo Rename' }).click();
  await expect(figure(page, LAYERED, 'Insurant')).toBeVisible();
  await page.getByRole('button', { name: 'Undo Change Opacity' }).click();
  await expect.poll(async () => (await stored(request, CLIENT)).alpha ?? 255).toBe(255);
});

/** Someone else deletes an object of the view, which the page hears of by its event stream. */
async function deletedElsewhere(request: APIRequestContext, id: string) {
  const versions = await request.get(`/api/models/${modelId}/versions?ids=${id}`);
  const { items } = (await versions.json()) as { items: { version: string }[] };
  const operation = {
    type: 'delete',
    targets: [{ target: { kind: 'component', id }, expected: items[0]?.version }],
  };
  const response = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: { operation },
  });
  expect(response.status(), await response.text()).toBe(200);
}

test('keeps what is typed for the objects that someone else leaves, and gives it up with the one shown (#571)', async ({
  page,
  request,
}) => {
  await figure(page, LAYERED, 'Client').click();
  await figure(page, LAYERED, 'Insurant').click({ modifiers: ['Control'] });
  await expect(page.getByRole('heading', { name: '(Multiple Selection)' })).toBeVisible();
  const opacity = (await appearance(page)).getByRole('spinbutton', { name: 'Fill Opacity' });
  await opacity.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('1');
  await deletedElsewhere(request, INSURANT);
  await expect(figure(page, LAYERED, 'Insurant')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Client (Business Actor)' })).toBeVisible();
  await expect(opacity).toBeFocused();
  await page.keyboard.type('00');
  await expect(opacity).toHaveValue('100');

  // The browser reports a change of a number field that is taken off the page, which is no edit. The
  // edit after it tells: its answer comes after that of any edit that the page sent before.
  const sent: unknown[] = [];
  page.on('request', (each) => {
    if (each.method() === 'POST' && each.url().endsWith(`/api/models/${modelId}/operations`)) {
      sent.push(each.postDataJSON());
    }
  });
  await deletedElsewhere(request, CLIENT);
  await expect(figure(page, LAYERED, 'Client')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Layered View', exact: true })).toBeVisible();
  const dropped = 'What you had not entered yet was dropped: Fill Opacity "100".';
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText(dropped);
  await figure(page, LAYERED, 'Register').click({ position: { x: 8, y: 30 } });
  await expect(page.getByRole('heading', { name: 'Register (Business Process)' })).toBeVisible();
  await opacity.fill('50');
  await opacity.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo Change Opacity' })).toBeVisible();
  expect(sent).toMatchObject([{ operation: { type: 'setFormat', formats: { alpha: 50 } } }]);
  await expect(page.getByText('was not done')).toHaveCount(0);
});

test('formats every selected object as one command', async ({ page, request }) => {
  await figure(page, LAYERED, 'Client').click();
  await figure(page, LAYERED, 'Insurant').click({ modifiers: ['Control'] });
  const properties = await appearance(page);
  await expect(page.getByRole('heading', { name: '(Multiple Selection)' })).toBeVisible();
  await properties.getByRole('combobox', { name: 'Line Width' }).selectOption('3');
  await expect(page.getByRole('button', { name: 'Undo Line Width' })).toBeVisible();
  await expect.poll(async () => (await stored(request, CLIENT)).lineWidth).toBe(3);
  expect((await stored(request, INSURANT)).lineWidth).toBe(3);
  await page.getByRole('button', { name: 'Undo Line Width' }).click();
  await expect.poll(async () => (await stored(request, CLIENT)).lineWidth).toBe(1);
  expect((await stored(request, INSURANT)).lineWidth).toBe(1);
});

test('formats a connection in the Appearance tab', async ({ page, request }) => {
  await rulesRead(page, LAYERED, 'Client');
  // A new association from Client to Archisurance, selected once it is drawn.
  const tool = page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Association relation', exact: true });
  await tool.click();
  const middle = async (text: string) => {
    const box = await boxOf(figure(page, LAYERED, text));
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const client = await middle('Client');
  const archisurance = await middle('Archisurance');
  await page.mouse.click(client.x, client.y);
  await page.mouse.move(archisurance.x, archisurance.y, { steps: 4 });
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(page.getByRole('button', { name: 'Undo Create Connection' })).toBeVisible();

  const properties = await appearance(page);
  await expect(properties.getByRole('checkbox', { name: 'Show Label' })).toBeChecked();
  await properties.getByRole('combobox', { name: 'Line Width' }).selectOption('3');
  await expect(page.getByRole('button', { name: 'Undo Line Width' })).toBeVisible();
  await properties.getByRole('combobox', { name: 'Label Position' }).selectOption('2');
  await expect(page.getByRole('button', { name: 'Undo Connection Text Position' })).toBeVisible();
  // The offset applies to a label in the middle only.
  await expect(properties.getByRole('combobox', { name: 'Label Offset' })).toBeDisabled();
  await properties.getByLabel('Choose Line Colour').fill('#ff0000');
  await expect(page.getByRole('button', { name: 'Undo Line Colour' })).toBeVisible();

  const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
  const content = (await response.json()) as { view: Record<string, unknown> };
  const found: Record<string, unknown>[] = [];
  const visit = (object: Record<string, unknown>) => {
    for (const name of ['children', 'sourceConnections']) {
      for (const child of (object[name] as Record<string, unknown>[] | undefined) ?? []) {
        if (child.eClass === 'DiagramModelArchimateConnection' && child.lineWidth === 3) {
          found.push(child);
        }
        visit(child);
      }
    }
  };
  visit(content.view);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ textPosition: 2, lineColor: '#ff0000' });
  await exportPassesTheChecker(request, modelId);
});

test('sets a label expression with its preview, on an object and on a folder', async ({
  page,
  request,
}) => {
  await figure(page, LAYERED, 'Client').click();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await properties.getByRole('tab', { name: 'Label' }).click();
  const field = properties.getByRole('textbox', { name: 'Label Expression' });
  await field.fill('${name} (${type})');
  // The preview renders the expression as the view will, before it is applied.
  await expect(properties.getByRole('status', { name: 'Preview:' })).toHaveText(
    'Client (Business Actor)',
  );
  await field.press('Control+Enter');
  await expect(page.getByRole('button', { name: 'Undo Set expression' })).toBeVisible();
  const view = async () =>
    (await (await request.get(`/api/models/${modelId}/views/${LAYERED}`)).json()) as {
      labels: Record<string, string>;
    };
  expect((await view()).labels[CLIENT]).toBe('Client (Business Actor)');
  await expect(
    viewCanvas(page, LAYERED).locator(`[data-id="${CLIENT}"]`).filter({ hasText: 'Business' }),
  ).toHaveCount(1);

  // A folder's expression renders the concepts in it in the model tree.
  await treeRow(page, 'Business', 2).dblclick();
  await treeRow(page, 'Actors', 3).click();
  await properties.getByRole('tab', { name: 'Label' }).click();
  await properties.getByRole('textbox', { name: 'Label Expression' }).fill('${name}!');
  await expect(properties.getByText(/^Preview of /)).toBeVisible();
  await properties.getByRole('textbox', { name: 'Label Expression' }).press('Control+Enter');
  await expect(page.getByRole('button', { name: 'Undo Set expression' })).toBeVisible();
  await treeRow(page, 'Actors', 3).dblclick();
  await expect(treeRow(page, 'Client!', 4)).toBeVisible();
  await exportPassesTheChecker(request, modelId);

  await page.getByRole('button', { name: 'Undo Set expression' }).click();
  await expect(treeRow(page, 'Client', 4)).toBeVisible();
  await page.getByRole('button', { name: 'Undo Set expression' }).click();
  await expect.poll(async () => (await view()).labels[CLIENT]).toBeUndefined();
});

test('switches the figure of an object in the Figure tab', async ({ page, request }) => {
  await figure(page, LAYERED, 'Client').click();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await properties.getByRole('tab', { name: 'Figure' }).click();
  const figures = properties.getByRole('radiogroup', { name: 'Figure Type' });
  await expect(figures.getByRole('radio', { name: 'The box with an icon' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await figures.getByRole('radio', { name: 'The figure of the element type' }).click();
  await expect(page.getByRole('button', { name: 'Undo Figure Type' })).toBeVisible();
  await expect.poll(async () => (await stored(request, CLIENT)).type).toBe(1);
  await page.getByRole('button', { name: 'Undo Figure Type' }).click();
  await expect.poll(async () => (await stored(request, CLIENT)).type).toBe(0);
});

const KITCHEN_SINK = new URL(
  '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
  import.meta.url,
);
const APPEARANCE = 'id-view-appearance';

test('chooses an image from the gallery, fills an object with it, and resets its aspect ratio', async ({
  page,
  request,
}) => {
  // The kitchen sink holds images; a copy is imported beside the copy of Archisurance.
  test.setTimeout(120_000);
  const imported = await request.post('/api/models/import?fileName=kitchen-sink.archimate', {
    headers: {
      ...MUTATION_HEADERS,
      'content-type': 'application/octet-stream',
      accept: 'application/json',
    },
    data: readFileSync(KITCHEN_SINK),
    timeout: 60_000,
  });
  expect(imported.status()).toBe(201);
  const sink = ((await imported.json()) as { id: string }).id;
  try {
    await page.goto(`/#/models/${sink}/views/${APPEARANCE}`);
    const canvas = viewCanvas(page, APPEARANCE);
    const component = async (id: string) => {
      const response = await request.get(`/api/models/${sink}/views/${APPEARANCE}`);
      const content = (await response.json()) as { view: { children: Record<string, unknown>[] } };
      return content.view.children.find((child) => child.id === id) ?? {};
    };
    const properties = page.getByRole('tabpanel', { name: 'Properties' });

    // A business role without an image takes one of the model's images as its own.
    await canvas.locator('[data-id="id-av-alpha"]').click({ position: { x: 10, y: 30 } });
    await properties.getByRole('tab', { name: 'Image' }).click();
    await expect(properties.getByRole('button', { name: 'Choose an image' })).toBeDisabled();
    await properties.getByRole('combobox', { name: 'Image' }).selectOption('1');
    await expect(page.getByRole('button', { name: 'Undo Image Source' })).toBeVisible();
    await properties.getByRole('button', { name: 'Choose an image' }).click();
    const gallery = page.getByRole('dialog', { name: 'My Images' });
    const thumbnails = gallery.getByRole('listbox', { name: 'My Images' }).getByRole('option');
    await expect(thumbnails).toHaveCount(4);
    // Archi gives every image a path of its own; the largest, the picture, comes last.
    const picture = thumbnails.last();
    const path = await picture.getAttribute('aria-label');
    await picture.click();
    await gallery.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('button', { name: 'Undo Set Image' })).toBeVisible();
    expect((await component('id-av-alpha')).imagePath).toBe(path);

    // An object whose image fills it takes the image's ratio from Position ▸.
    const marker = canvas.locator('[data-id="id-av-custom-image"]');
    await marker.click({ position: { x: 60, y: 45 } });
    await properties.getByRole('combobox', { name: 'Position' }).selectOption('9');
    await expect(page.getByRole('button', { name: 'Undo Icon Position' })).toBeVisible();
    const before = (await component('id-av-custom-image')).bounds as {
      width: number;
      height: number;
    };
    await marker.click({ button: 'right', position: { x: 60, y: 45 } });
    const positionMenu = await openSubmenu(page, 'Position');
    await positionMenu.getByRole('menuitem', { name: 'Reset Image Aspect Ratio' }).click();
    await expect(page.getByRole('button', { name: 'Undo Reset Image Aspect Ratio' })).toBeVisible();
    // The marker is square: the object keeps its width and takes it as its height.
    const after = (await component('id-av-custom-image')).bounds as {
      width: number;
      height: number;
    };
    expect(after).toMatchObject({ width: before.width, height: before.width });
    await exportPassesTheChecker(request, sink);
  } finally {
    await deleteModel(request, sink);
  }
});

test('paints the format of one object onto another with the Format Painter', async ({
  page,
  request,
}) => {
  const palette = page.getByRole('complementary', { name: 'Palette' });
  const filled = async () => {
    const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
    const content = (await response.json()) as { view: Record<string, unknown> };
    let count = 0;
    const visit = (object: Record<string, unknown>) => {
      for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
        if (child.fillColor === '#ff8080') {
          count += 1;
        }
        visit(child);
      }
    };
    visit(content.view);
    return count;
  };
  const before = await filled();
  await palette.getByRole('button', { name: 'Format Painter (empty)' }).click();
  // A click on Client takes its format: its fill colour, #ff8080.
  await figure(page, LAYERED, 'Client').click({ position: { x: 8, y: 30 } });
  await expect(palette.getByRole('button', { name: 'Format Painter (primed)' })).toBeVisible();
  // With the space bar held, a drag from another process moves the view, and paints nothing (#686):
  // else the count below would have it too.
  await dragsTheViewFrom(page, viewRoot(page, LAYERED), figure(page, LAYERED, 'Accept'));
  // The tool stays in hand: a click on Register, a yellow process, paints it as one command.
  await figure(page, LAYERED, 'Register').click({ position: { x: 8, y: 30 } });
  await expect(page.getByRole('button', { name: 'Undo Format Painter' })).toBeVisible();
  await expect.poll(filled).toBe(before + 1);
  await exportPassesTheChecker(request, modelId);
  await page.getByRole('button', { name: 'Undo Format Painter' }).click();
  await expect.poll(filled).toBe(before);

  // A double click on the background clears it; at 10% the view's corner is background.
  for (let step = 0; step < 4; step += 1) {
    await page.getByRole('button', { name: 'Zoom Out' }).click();
  }
  await viewCanvas(page, LAYERED).dblclick({ position: { x: 5, y: 5 } });
  await expect(palette.getByRole('button', { name: 'Format Painter (empty)' })).toBeVisible();
});

test('adds a legend of the view, sets its options in the Legend tab, and sizes it to fit', async ({
  page,
  request,
}) => {
  const palette = page.getByRole('complementary', { name: 'Palette' });
  const box = await boxOf(viewCanvas(page, LAYERED));
  // The legend as stored, wherever it was placed: on the view or in a group.
  const legend = async () => {
    const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
    const content = (await response.json()) as { view: Record<string, unknown> };
    const find = (object: Record<string, unknown>): Record<string, unknown> | undefined => {
      for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
        const found =
          child.eClass === 'DiagramModelNote' && child.name === 'Legend' ? child : find(child);
        if (found !== undefined) {
          return found;
        }
      }
      return undefined;
    };
    return find(content.view) ?? {};
  };
  // Drawn to size at the bottom right, where the Layered View shows nothing at 100%.
  await palette.getByRole('button', { name: 'Legend' }).click();
  const start = { x: box.x + box.width - 320, y: box.y + box.height - 200 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 140, start.y + 70, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await expect(properties.getByRole('heading', { level: 2, name: 'Legend' })).toBeVisible();
  expect(featureOf(await legend(), 'legend')).toBe('display=15,rows=15,offset=0,color=1,sort=1');
  // It lists the concepts of the view, the relationships last.
  const drawn = viewCanvas(page, LAYERED)
    .locator(':scope > g > g:first-child > g')
    .filter({ hasText: 'Serving relation' })
    .first();
  await expect(drawn).toContainText('Business Actor');

  await properties.getByRole('tab', { name: 'Legend' }).click();
  const rows = properties.getByRole('spinbutton', { name: 'Rows per Column' });
  await rows.fill('5');
  await rows.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo Legend Rows' })).toBeVisible();
  await expect
    .poll(async () => featureOf(await legend(), 'legend'))
    .toBe('display=15,rows=5,offset=0,color=1,sort=1');

  // Default Size fits the legend to its entries: five rows of 22 with the margins.
  await page.mouse.click(start.x + 10, start.y + 10);
  await page.keyboard.press('Control+/');
  await expect(page.getByRole('button', { name: 'Undo Default Size' })).toBeVisible();
  await expect
    .poll(async () => ((await legend()).bounds as { height: number } | undefined)?.height)
    .toBe(5 * 22 + 10);
  expect(((await legend()).bounds as { width: number }).width).toBeGreaterThan(140);
  await exportPassesTheChecker(request, modelId);
});

test('sets the model’s appearance defaults, which new objects of the palette take', async ({
  page,
  request,
}) => {
  const palette = page.getByRole('complementary', { name: 'Palette' });
  const box = await boxOf(viewCanvas(page, LAYERED));
  const model = async () =>
    (
      (await (await request.get(`/api/models/${modelId}`)).json()) as {
        appearance: { fillColours: Record<string, string>; figures: Record<string, number> };
      }
    ).appearance;
  /** The objects of the view, wherever they are, that show an element of a class. */
  const objectsOf = async (elementType: string) => {
    const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
    const content = (await response.json()) as {
      view: Record<string, unknown>;
      concepts: { id: string; type: string }[];
    };
    const ids = new Set(
      content.concepts.filter((concept) => concept.type === elementType).map((each) => each.id),
    );
    const found: Record<string, unknown>[] = [];
    const visit = (object: Record<string, unknown>) => {
      for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
        if (typeof child.archimateElement === 'string' && ids.has(child.archimateElement)) {
          found.push(child);
        }
        visit(child);
      }
    };
    visit(content.view);
    return found;
  };

  // The Colours tab: Business Function in a colour of the model's.
  await treeRow(page, 'Archisurance', 1).click();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await properties.getByRole('tab', { name: 'Colours' }).click();
  await properties.getByText('Business elements', { exact: true }).click();
  await properties.getByRole('option', { name: 'Business Function' }).click();
  await properties
    .getByLabel('Choose the colour of Business Function')
    .evaluate((input: HTMLInputElement) => {
      input.value = '#abcdef';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  await expect(page.getByRole('button', { name: 'Undo Appearance Defaults' })).toBeVisible();
  await expect
    .poll(async () => (await model()).fillColours)
    .toEqual({
      BusinessFunction: '#abcdef',
    });
  await expect(properties.getByRole('option', { name: 'Business Function *' })).toBeVisible();

  // The Figures tab: Business Function as its own figure.
  await properties.getByRole('tab', { name: 'Figures' }).click();
  await properties
    .getByRole('radio', { name: 'Business Function: The figure of the element type' })
    .click();
  await expect.poll(async () => (await model()).figures).toEqual({ BusinessFunction: 1 });

  // A new Business Function of the palette takes both, at the square size of its figure.
  const before = (await objectsOf('BusinessFunction')).length;
  await palette.getByRole('button', { name: 'Business Function' }).click();
  await page.mouse.click(box.x + box.width - 160, box.y + box.height - 80);
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  await expect.poll(async () => (await objectsOf('BusinessFunction')).length).toBe(before + 1);
  const created = (await objectsOf('BusinessFunction')).find(
    (object) => object.fillColor === '#abcdef',
  );
  expect(created).toMatchObject({ type: 1, bounds: { width: 55, height: 55 } });
  await exportPassesTheChecker(request, modelId);
});
