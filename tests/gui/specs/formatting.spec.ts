// Formatting in a view (iteration 13): the Appearance tab of the properties formats the selected
// objects as Archi's property sections do, one command per edit, which the view draws at once and
// Undo takes back; a selection of several objects is formatted as one; the direct editor shows a
// label in its figure's font. On a copy of Archisurance that each test imports and deletes again,
// never on the demo model; the export of the formatted model passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  openModel,
  treeRow,
  viewCanvas,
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
  // A new association from Client to Archisurance, selected once it is drawn.
  const tool = page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Association relation', exact: true });
  await tool.click();
  const middle = async (text: string) => {
    const box = await figure(page, LAYERED, text).boundingBox();
    if (box === null) {
      throw new Error(`${text} has no box`);
    }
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
