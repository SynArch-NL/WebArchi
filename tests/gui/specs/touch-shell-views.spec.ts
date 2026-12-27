// The views in the touch shell (#174, touch-shell-plan §2.2 and §2.7), in the projects of a phone,
// a tablet, and a PC with touch, on copies of Archisurance:
// - New View in the view picker creates an ArchiMate view with its viewpoint, which opens. The flow
//   holds the read of the model's folders back until after Create, which waits for them (#598). The
//   picker adds a note, a group, a legend, and a reference to the Layered View to the view; a double
//   tap on the reference opens the Layered View, which is exported as an image from its menu;
// - a view's sheet in the view picker renames the view and deletes it.
// After every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page, type TestInfo } from '../test.ts';

import {
  boxOf,
  deleteModel,
  detailsRead,
  exportPassesTheChecker,
  importArchisurance,
} from '../support.ts';
import { recordSheetAndHistory } from '../sheet-record.ts';
import { doubleTap, longPress, tap, type ScreenPoint } from '../touch.ts';

/** The Layered View of Archisurance, and a view of it to rename and delete. */
const LAYERED = '4056';
const ACTOR_COOPERATION = '4165';

let modelId = '';

/** The children of a view as stored. */
async function childrenOf(
  request: APIRequestContext,
  viewId: string,
): Promise<{ eClass: string; name?: string; referencedModel?: string; features?: unknown[] }[]> {
  const answer = await request.get(`/api/models/${modelId}/views/${viewId}`);
  const { view } = (await answer.json()) as { view: { children?: never[] } };
  return view.children ?? [];
}

/** A point of the open view's canvas, from its top left corner. */
async function onCanvas(page: Page, x: number, y: number): Promise<ScreenPoint> {
  const box = await boxOf(page.locator('[data-view] > div > svg'));
  return { x: box.x + x, y: box.y + y };
}

/** The picker by a double tap on an empty spot. */
async function picker(page: Page, at: ScreenPoint) {
  await doubleTap(page, at);
  const dialog = page.getByRole('dialog', { name: 'Add to View' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openModel(page: Page, view?: string) {
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(
    `/#/models/${encodeURIComponent(modelId)}${view === undefined ? '' : `/views/${view}`}`,
  );
}

/** Holds the reads of the model's top-level folders back until the answer is called (#598). */
async function holdFolders(page: Page): Promise<() => void> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/models\/[^/]+\/tree$/, async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

/** What attaches the record of the details sheet and the history to a failed flow (#262). */
let attachRecord: ((testInfo: TestInfo) => Promise<void>) | undefined;

test.beforeEach(async ({ page }) => {
  attachRecord = await recordSheetAndHistory(page);
});

test.afterEach(async ({ request }, testInfo) => {
  try {
    await attachRecord?.(testInfo);
  } finally {
    attachRecord = undefined;
  }
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('creates a view with its viewpoint and builds it with the view objects, a reference among them', async ({
  page,
  request,
}) => {
  modelId = await importArchisurance(request);
  const releaseFolders = await holdFolders(page);
  await openModel(page);

  // Without a view, the picker opens: New View, an ArchiMate view of the Layered viewpoint. Create
  // waits for the folder of the views, with the sheet open and one view for two taps.
  const views = page.getByRole('dialog', { name: 'Views' });
  await views.getByRole('button', { name: 'New View' }).tap();
  const sheet = page.getByRole('dialog', { name: 'New View' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Touch Landscape');
  await sheet.getByRole('combobox', { name: 'Viewpoint' }).selectOption('layered');
  await sheet.getByRole('button', { name: 'Create' }).tap();
  await expect(sheet.getByRole('status')).toHaveText(
    'Reading the folders of the model, then creating the view…',
  );
  await sheet.getByRole('button', { name: 'Create' }).tap();
  await expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('Touch Landscape');
  releaseFolders();
  await expect(page).toHaveURL(/\/views\//);
  await expect(sheet).toBeHidden();
  const viewId = decodeURIComponent(page.url().split('/views/')[1] ?? '');
  await expect(page.locator(`[data-view="${viewId}"] > div > svg`)).toBeVisible();
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/views/${viewId}`);
      const { view } = (await answer.json()) as { view: { name?: string; viewpoint?: string } };
      return [view.name, view.viewpoint];
    })
    .toEqual(['Touch Landscape', 'layered']);
  const found = await request.get(
    `/api/models/${modelId}/search?text=Touch%20Landscape&views=true`,
  );
  expect(((await found.json()) as { matches: unknown[] }).matches).toHaveLength(1);

  // A note, named in place; a group, named in place; a legend.
  await (
    await picker(page, await onCanvas(page, 30, 30))
  )
    .getByRole('button', { name: 'Note' })
    .tap();
  const label = page.getByRole('textbox', { name: 'Label' });
  await expect(label).toBeVisible();
  await label.fill('Touch note');
  await label.press('Control+Enter');
  await expect(label).toBeHidden();
  await (
    await picker(page, await onCanvas(page, 30, 180))
  )
    .getByRole('button', { name: 'Group', exact: true })
    .tap();
  await expect(label).toBeVisible();
  await label.fill('Touch group');
  await label.press('Enter');
  await expect(label).toBeHidden();
  await (
    await picker(page, await onCanvas(page, 30, 380))
  )
    .getByRole('button', { name: 'Legend' })
    .tap();
  // The legend's settings in the details sheet: its rows per column, kept within their limit.
  // The legend lies where the picker was opened, its top left corner at the double tap.
  await tap(page, await onCanvas(page, 50, 400));
  const rows = page
    .getByRole('complementary', { name: 'Details' })
    .getByRole('spinbutton', { name: 'Rows per Column', includeHidden: true });
  // `Details` of the action bar, and the field focused before the frame in which the sheet's head
  // takes the focus from the bar that gives way: the field keeps it, and Enter applies its typing
  // with the sheet open (#262). The folded sheet holds the field, hidden; React shows it a
  // microtask after the click, still before that frame.
  // A tap on `Details` would reach the frame after the field, so the press comes from the page,
  // once the button shows and takes it; `touch-shell-tools.spec.ts` taps it as a finger does.
  await expect(rows).toBeAttached();
  const detailsButton = page.getByRole('button', { name: 'Details', exact: true });
  await expect(detailsButton).toBeVisible();
  await expect(detailsButton).toBeEnabled();
  const details = await detailsButton.elementHandle();
  const field = await rows.elementHandle();
  await page.evaluate(
    async ([button, input]) => {
      if (!(button instanceof HTMLElement) || !(input instanceof HTMLElement)) {
        throw new Error('No button or field');
      }
      button.click();
      for (let turn = 0; turn < 50 && input.closest('[hidden]') !== null; turn++) {
        await Promise.resolve();
      }
      if (input.closest('[hidden]') !== null) {
        throw new Error('The sheet did not show the field within its microtasks');
      }
      input.focus();
    },
    [details, field] as const,
  );
  await expect(rows).toBeFocused();
  await rows.fill('999');
  await rows.press('Enter');
  await expect(rows).toHaveValue('100');
  // The sheet stays open: the field shows, with the focus.
  await expect(rows).toBeVisible();
  await expect(rows).toBeFocused();
  await detailsRead(page.getByRole('complementary', { name: 'Details' }));
  await page.getByRole('button', { name: 'Hide the details' }).tap();
  // A tap on an empty spot selects nothing, and the action bar beside the legend goes.
  await tap(page, await onCanvas(page, 380, 120));
  await expect(page.getByRole('toolbar', { name: /^Actions of / })).toHaveCount(0);
  // A reference to the Layered View, from the picker's views.
  // Right of the legend, which its rows made taller, and below the group.
  const references = await picker(page, await onCanvas(page, 300, 450));
  await references.getByRole('button', { name: /Layers/ }).tap();
  await page.getByRole('option', { name: 'Views', exact: true }).tap();
  await references.getByRole('button', { name: /^Layered View/ }).tap();
  await expect
    .poll(async () => (await childrenOf(request, viewId)).map((child) => child.eClass).sort())
    .toEqual([
      'DiagramModelGroup',
      'DiagramModelNote',
      'DiagramModelNote',
      'DiagramModelReference',
    ]);
  const children = await childrenOf(request, viewId);
  expect(children.find((child) => child.eClass === 'DiagramModelGroup')?.name).toBe('Touch group');
  expect(children.find((child) => child.eClass === 'DiagramModelReference')?.referencedModel).toBe(
    LAYERED,
  );

  // A double tap on the reference opens the Layered View.
  const reference = page
    .locator(`[data-view="${viewId}"] > div > svg`)
    .getByText('Layered View', { exact: true });
  const box = await boxOf(reference);
  await doubleTap(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await expect(page).toHaveURL(new RegExp(`/views/${LAYERED}$`));
  await expect(page.locator(`[data-view="${LAYERED}"] > div > svg`)).toBeVisible();

  // Export View As Image from the menu of the empty canvas.
  await longPress(page, await onCanvas(page, 4, 4));
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export View As SVG' }).tap();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.svg$/);
});

test('renames and deletes a view from its sheet in the view picker', async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page);
  const views = page.getByRole('dialog', { name: 'Views' });
  await views.getByRole('button', { name: 'Details of Actor Cooperation view' }).tap();
  const sheet = page.getByRole('dialog', { name: 'Actor Cooperation view' });
  const name = sheet.getByRole('textbox', { name: 'Name' });
  await name.fill('Partner Cooperation');
  await name.press('Enter');
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/views/${ACTOR_COOPERATION}`);
      return ((await answer.json()) as { view: { name?: string } }).view.name;
    })
    .toBe('Partner Cooperation');
  await page
    .getByRole('dialog', { name: 'Partner Cooperation' })
    .getByRole('button', { name: 'Delete from Model' })
    .tap();
  await page.getByRole('dialog', { name: 'Delete' }).getByRole('button', { name: 'Yes' }).tap();
  await expect
    .poll(async () =>
      (await request.get(`/api/models/${modelId}/views/${ACTOR_COOPERATION}`)).status(),
    )
    .toBe(404);
  await expect(views.getByRole('button', { name: 'Partner Cooperation' })).toHaveCount(0);
});
