// The browser's back in the touch shell (#220), in the projects of a phone, a tablet, and a PC with
// touch, on a copy of Archisurance opened at the overview of its views and then at its Layered View:
// - back cancels a rename in place, with the old name stored and shown, and keeps the view; the
//   next back opens the overview of the views;
// - back closes the `⋯` menu, the New Element picker, and a dialog, and forward does not open the
//   menu again;
// - back closes the layers over the view one at a time, the topmost first: the folder chooser of
//   Move To…, the sheet of a view that opened it, and the view picker under them;
// - back ends a typing in the details sheet without applying it, and folds the sheet where it
//   covers the view;
// - a picker closed by Escape and a dialog closed by its own button leave nothing behind: the next
//   back leaves the view at once, and forward returns to it, without the overview of the views.
// The export passes Archi's checker after every flow.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
} from '../support.ts';
import { doubleTap, tap, type ScreenPoint } from '../touch.ts';

const LAYERED = '4056';

let modelId = '';

const IN_VIEW = new RegExp(`/views/${LAYERED}$`);

async function middleOf(page: Page, text: string): Promise<ScreenPoint> {
  const box = await boxOf(figure(page, LAYERED, text));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The names of the elements of the Layered View, as the app-api stores them. */
async function storedNames(request: APIRequestContext): Promise<string> {
  const answer = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
  return JSON.stringify(await answer.json());
}

/** The browser's back, as a phone's back button gives it. */
async function back(page: Page): Promise<void> {
  await page.goBack();
}

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  // The overview of the views, and the Layered View opened from it.
  await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
  const views = page.getByRole('dialog', { name: 'Views' });
  await views.getByRole('searchbox').fill('Layered');
  await views.getByRole('button', { name: 'Layered View', exact: true }).tap();
  await expect(page).toHaveURL(IN_VIEW);
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('cancels a rename by back, keeps the view, and leaves it on the next back', async ({
  page,
  request,
}) => {
  await doubleTap(page, await middleOf(page, 'Client'));
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeVisible();
  await editor.fill('Renamed Client');

  await back(page);
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL(IN_VIEW);
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
  expect(await storedNames(request)).not.toContain('Renamed Client');

  // The next back leaves the view for the overview of the views.
  await back(page);
  await expect(page.getByRole('dialog', { name: 'Views' })).toBeVisible();
  await expect(page).not.toHaveURL(/\/views\//);
  expect(await storedNames(request)).not.toContain('Renamed Client');
});

test('closes menus, pickers, and sheets by back, the topmost first, and forward opens none again', async ({
  page,
}) => {
  // The `⋯` menu.
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  const more = page.getByRole('menu', { name: 'More' });
  await expect(more).toBeVisible();
  await back(page);
  await expect(more).toBeHidden();
  await page.goForward();
  await expect(more).toBeHidden();
  await expect(page).toHaveURL(IN_VIEW);

  // The New Element picker.
  await page.getByRole('button', { name: 'New Element' }).tap();
  const picker = page.getByRole('dialog', { name: 'New Element' });
  await expect(picker).toBeVisible();
  await back(page);
  await expect(picker).toBeHidden();

  // A dialog of the page (`<dialog>`), shared with the classic shell: back cancels it as Escape does.
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Export to CSV…' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Export Model to CSV files' });
  await expect(dialog).toBeVisible();
  await back(page);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(IN_VIEW);

  // The view picker over the view, the sheet of a view over it, and Move To… over that.
  await page.getByRole('button', { name: 'Archisurance, Layered View: Choose a View' }).tap();
  const views = page.getByRole('dialog', { name: 'Views' });
  await views.getByRole('searchbox').fill('Layered');
  await views.getByRole('button', { name: 'Details of Layered View' }).tap();
  const sheet = page.getByRole('dialog', { name: /^Layered View/ });
  await sheet.getByRole('button', { name: 'Move To…' }).tap();
  const chooser = page.getByRole('dialog', { name: 'Move Layered View' });
  await expect(chooser).toBeVisible();

  await back(page);
  await expect(chooser).toBeHidden();
  await expect(sheet).toBeVisible();
  await back(page);
  await expect(sheet).toBeHidden();
  await expect(views).toBeVisible();
  await back(page);
  await expect(views).toBeHidden();
  await expect(page).toHaveURL(IN_VIEW);
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
});

test('ends a typing in the details sheet by back without applying it, and folds the sheet', async ({
  page,
  request,
}) => {
  await tap(page, await middleOf(page, 'Client'));
  const details = page.getByRole('complementary', { name: 'Details' });
  await details.getByRole('button', { name: 'Show the details' }).tap();
  const name = details.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).toHaveValue('Client');
  await name.fill('Typed Client');

  await back(page);
  await expect(name).toHaveValue('Client');
  await expect(page).toHaveURL(IN_VIEW);

  // Below 1024 pixels the sheet covers the view, and back folds it; beside the view from them, it
  // is a panel, which back leaves as it is.
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await back(page);
    await expect(details.getByRole('button', { name: 'Show the details' })).toBeVisible();
    await expect(page).toHaveURL(IN_VIEW);
  }
  expect(await storedNames(request)).not.toContain('Typed Client');
});

test('leaves nothing behind when a picker closes by Escape or a dialog by its own button', async ({
  page,
}) => {
  const overview = page.getByRole('dialog', { name: 'Views' });

  // A picker closed by Escape: the next back leaves the view at once, and forward returns to it.
  await page.getByRole('button', { name: 'New Element' }).tap();
  const picker = page.getByRole('dialog', { name: 'New Element' });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await back(page);
  await expect(overview).toBeVisible();
  await expect(page).not.toHaveURL(/\/views\//);
  await page.goForward();
  await expect(page).toHaveURL(IN_VIEW);
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
  // The overview belongs to the model's screen, and the view's screen does not keep it.
  await expect(overview).toBeHidden();
  await expect(picker).toBeHidden();

  // A dialog closed by its own button.
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Export to CSV…' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Export Model to CSV files' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).tap();
  await expect(dialog).toBeHidden();
  await back(page);
  await expect(overview).toBeVisible();
  await expect(page).not.toHaveURL(/\/views\//);
});
