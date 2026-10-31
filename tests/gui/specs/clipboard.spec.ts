// Copy, Cut, Paste, and Paste Special in a view (iteration 14, workset 4), on copies of
// Archisurance that each test imports and deletes again, never on the demo model. After every flow
// the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  openModel,
  treeRow,
  viewCanvas,
  MUTATION_HEADERS,
} from '../support.ts';

const LAYERED = '4056';
const NEW_VIEW = 'id-clipboard-view';
/** The text of a figure of Client's copy, which its figure may break after Client. */
const COPY_TEXT = 'Client ?\\(copy\\)';

let modelId = '';

/** A new, empty view in the model, made before the workbench reads the model tree. */
async function createView(request: APIRequestContext, model: string) {
  const tree = await request.get(`/api/models/${model}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const created = await request.post(`/api/models/${model}/operations`, {
    headers: MUTATION_HEADERS,
    data: {
      operation: {
        type: 'createView',
        folder: views?.id,
        viewType: 'ArchimateDiagramModel',
        id: NEW_VIEW,
        name: 'Clipboard view',
      },
    },
  });
  expect(created.status()).toBe(200);
}

/** Opens the new view. */
async function openNewView(page: Page) {
  await treeRow(page, 'Clipboard view', 3).dblclick();
  await expect(viewCanvas(page, NEW_VIEW)).toBeVisible();
}

/** Presses on the background of a view at a point of its canvas, which also focuses it. */
async function pressBackground(page: Page, viewId: string, x: number, y: number) {
  const box = await viewCanvas(page, viewId).boundingBox();
  if (box === null) {
    throw new Error('The view has no box');
  }
  await page.mouse.click(box.x + x, box.y + y);
  return { x: box.x + x, y: box.y + y };
}

async function selectFigure(page: Page, viewId: string, text: string) {
  await figure(page, viewId, text).click({ position: { x: 20, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: `${text} (Business Actor)` }),
  ).toBeVisible();
}

test.beforeEach(async ({ page, request }) => {
  modelId = '';
  modelId = await importArchisurance(request);
  await createView(request, modelId);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
});

test('copies a figure, pastes a copy into its view at the point pressed, and a reference into another view', async ({
  page,
}) => {
  await selectFigure(page, LAYERED, 'Client');
  await page.keyboard.press('Control+c');

  // Into the view that shows Client: a copy of the concept, its top left where the view was pressed.
  const pressed = await pressBackground(page, LAYERED, 30, 30);
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'Undo Paste' })).toBeVisible();
  const copy = figure(page, LAYERED, COPY_TEXT);
  await expect(copy).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (copy) (Business Actor)' }),
  ).toBeVisible();
  const box = await copy.boundingBox();
  expect(Math.abs((box?.x ?? 0) - pressed.x)).toBeLessThan(4);
  expect(Math.abs((box?.y ?? 0) - pressed.y)).toBeLessThan(4);

  // Undo takes the copy and its concept away.
  await page.getByRole('button', { name: 'Undo Paste' }).click();
  await expect(copy).toHaveCount(0);

  // Into a new view: a reference to Client.
  await openNewView(page);
  await pressBackground(page, NEW_VIEW, 40, 40);
  await page.keyboard.press('Control+v');
  await expect(figure(page, NEW_VIEW, 'Client')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
});

test('cuts a figure from its view and pastes it into another view, as a move', async ({ page }) => {
  await selectFigure(page, LAYERED, 'Client');
  await page.keyboard.press('Control+x');
  await expect(page.getByRole('button', { name: 'Undo Cut' })).toBeVisible();
  await expect(figure(page, LAYERED, 'Client')).toHaveCount(0);

  await openNewView(page);
  await pressBackground(page, NEW_VIEW, 40, 40);
  await page.keyboard.press('Control+v');
  await expect(figure(page, NEW_VIEW, 'Client')).toBeVisible();
});

test('pastes a duplicate with Paste Special, and remembers the answer', async ({ page }) => {
  await selectFigure(page, LAYERED, 'Client');
  await page.keyboard.press('Control+c');
  await openNewView(page);
  await pressBackground(page, NEW_VIEW, 40, 40);
  await page.keyboard.press('Control+Shift+v');
  const dialog = page.getByRole('dialog', { name: 'Paste Special' });
  await expect(
    dialog.getByRole('radio', { name: 'Always paste a reference to copied element' }),
  ).toBeChecked();
  await dialog.getByRole('radio', { name: 'Always paste a duplicate of copied element' }).check();
  await dialog.getByRole('button', { name: 'Paste' }).click();
  await expect(figure(page, NEW_VIEW, COPY_TEXT)).toBeVisible();

  // The view menu offers it again with the answer chosen last.
  await pressBackground(page, NEW_VIEW, 300, 300);
  await viewCanvas(page, NEW_VIEW).click({ button: 'right', position: { x: 300, y: 300 } });
  await page.getByRole('menuitem', { name: /^Paste Special/ }).click();
  await expect(
    dialog.getByRole('radio', { name: 'Always paste a duplicate of copied element' }),
  ).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('pastes into another model, in another tab, as copies with new IDs', async ({
  page,
  context,
  request,
}) => {
  const other = await importArchisurance(request);
  try {
    await selectFigure(page, LAYERED, 'Client');
    await page.keyboard.press('Control+c');

    // Another tab of the browser sees the copy (the browser's storage).
    const second = await context.newPage();
    await openModel(second, other);
    await treeRow(second, 'Layered View', 3).dblclick();
    await expect(figure(second, LAYERED, 'Client')).toBeVisible();
    await pressBackground(second, LAYERED, 30, 30);
    await second.keyboard.press('Control+v');
    await expect(second.getByRole('button', { name: 'Undo Paste' })).toBeVisible();
    // A copy keeps its name in another model; the view shows Client twice now.
    await expect(
      viewCanvas(second, LAYERED)
        .locator(':scope > g > g:first-child > g')
        .filter({ hasText: /^Client$/ }),
    ).toHaveCount(2);
    const view = await request.get(`/api/models/${other}/views/${LAYERED}`);
    const concepts = ((await view.json()) as { concepts: { id: string; name: string }[] }).concepts;
    expect(concepts.filter((item) => item.name === 'Client')).toHaveLength(2);
    await second.close();
    await exportPassesTheChecker(request, other);
  } finally {
    await deleteModel(request, other);
  }
});
