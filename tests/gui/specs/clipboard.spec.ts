// Copy, Cut, Paste, and Paste Special in a view (iteration 14, workset 4), on copies of
// Archisurance that each test imports and deletes again, never on the demo model. After every flow
// the export passes Archi's checker. The copy is the user's who made it: the next user of the
// browser cannot paste it (#301, ADR-0016).

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { GUI_MAIL_DOMAIN, firstSignIn } from '../mailpit.ts';
import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
  openModel,
  treeRow,
  viewCanvas,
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
  const box = await boxOf(viewCanvas(page, viewId));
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
  const box = await boxOf(copy);
  expect(Math.abs(box.x - pressed.x)).toBeLessThan(4);
  expect(Math.abs(box.y - pressed.y)).toBeLessThan(4);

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

test('leaves nothing of a copy for the next user of the browser, who cannot paste it', async ({
  page,
  request,
}) => {
  // Another user, who may edit the same model.
  const name = `gui-paste-${Date.now().toString(36)}`;
  const email = `${name}@${GUI_MAIL_DOMAIN}`;
  const password = 'a password for the gui paster';
  const created = await request.post('/api/users', {
    headers: MUTATION_HEADERS,
    data: {
      email,
      displayName: `GUI ${name}`,
      level: 'user',
      password,
      mustChangePassword: false,
    },
  });
  expect(created.status()).toBe(201);
  const userId = ((await created.json()) as { user: { id: string } }).user.id;
  /** Paste in the menu of an empty spot of the view; Paste Special is another entry. */
  const pasteInMenu = async () => {
    await viewCanvas(page, LAYERED).click({ button: 'right', position: { x: 30, y: 30 } });
    return page.getByRole('menuitem', { name: /^Paste(?! Special)/ });
  };
  const copyInBrowser = () =>
    page.evaluate(() => window.localStorage.getItem('webarchi.clipboard') !== null);
  /** Whether the workbench's layout, as the browser keeps it, names the open view. */
  const viewInLayout = () =>
    page.evaluate(() =>
      (window.localStorage.getItem('webarchi.workbench.layout.v1') ?? '').includes('Layered View'),
    );
  try {
    const given = await request.put(`/api/models/${modelId}/access/${userId}`, {
      headers: MUTATION_HEADERS,
      data: { role: 'editor' },
    });
    expect(given.status()).toBe(200);

    // The admin copies Client: the browser holds the copy, and Paste offers it.
    await selectFigure(page, LAYERED, 'Client');
    await page.keyboard.press('Control+c');
    await expect.poll(copyInBrowser).toBe(true);
    await expect(await pasteInMenu()).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect.poll(viewInLayout).toBe(true);
    // The admin closes the placeholder tab of the editor area, which then holds the view alone.
    const placeholder = page.locator('.dv-default-tab', { hasText: /^Views$/ });
    // The cross of a tab that is not in front shows under the pointer.
    await placeholder.hover();
    await placeholder.locator('.dv-default-tab-action').click();
    await expect(placeholder).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window.localStorage.getItem('webarchi.workbench.layout.v1') ?? '').includes('"welcome"'),
        ),
      )
      .toBe(false);

    // The admin signs out: the copy is gone from the browser, and the layout it keeps names no
    // view of the model; the shell it shows is kept.
    await page.getByRole('button', { name: 'Signed in as Administrator' }).click();
    await page.getByRole('menuitem', { name: 'Sign Out', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(await copyInBrowser()).toBe(false);
    expect(await viewInLayout()).toBe(false);
    expect(await page.evaluate(() => window.localStorage.getItem('webarchi.shell'))).toBe(
      'classic',
    );

    // The other user signs in on the same page, opens the same view, and has nothing to paste.
    await firstSignIn(page, email, password);
    await expect(page.getByRole('button', { name: `Signed in as GUI ${name}` })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
    // The editor area is where the admin left it, with its placeholder tab back: the view opens
    // there, and not in front of the model tree.
    await expect(placeholder).toBeVisible();
    await treeRow(page, 'Layered View', 3).dblclick();
    await expect(figure(page, LAYERED, 'Client')).toBeVisible();
    await expect(treeRow(page, 'Layered View', 3)).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Palette' })).toBeVisible();
    await expect(await pasteInMenu()).toBeDisabled();
    await page.keyboard.press('Escape');
    await pressBackground(page, LAYERED, 30, 30);
    await page.keyboard.press('Control+v');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(figure(page, LAYERED, COPY_TEXT)).toHaveCount(0);
    expect(await copyInBrowser()).toBe(false);
  } finally {
    const deleted = await request.delete(`/api/users/${userId}`, { headers: MUTATION_HEADERS });
    expect(deleted.status()).toBe(204);
  }
});
