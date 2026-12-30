// The style, arrangement, and clipboard of the touch shell (#175, touch-shell-plan §2.5 and §2.7),
// in the projects of a phone, a tablet, and a PC with touch, on copies of Archisurance that each
// test imports and deletes again:
// - `Style` colours an element, Copy Style and Paste Style give another its style, `Align…` lines
//   two up, and Order brings one to the front;
// - what is typed in the sheet applies to its object at a tap on another figure or an empty spot
//   (#571), also at one that leaves the selection as it is (#663);
// - Copy and Paste repeat an element within a view, and in another view;
// - the grid's settings and the view's router are in the canvas's menu.
// After every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '../test.ts';

import {
  boxOf,
  deleteModel,
  detailsRead,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  keepsTheStoredStyle,
  MUTATION_HEADERS,
  viewCanvas,
} from '../support.ts';
import { doubleTap, longPress, tap, type ScreenPoint } from '../touch.ts';

const VIEW = 'id-touch-style-view';
const OTHER = 'id-touch-style-other';

let modelId = '';

/** A new, empty view in the model. */
async function createView(request: APIRequestContext, id: string, name: string) {
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  const created = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: {
      operation: {
        type: 'createView',
        folder: views?.id,
        viewType: 'ArchimateDiagramModel',
        id,
        name,
      },
    },
  });
  expect(created.status()).toBe(200);
}

interface StoredObject {
  readonly id: string;
  readonly archimateElement?: string;
  readonly fillColor?: string | null;
  readonly alpha?: number;
  readonly bounds?: { readonly x: number; readonly y: number };
}

/** The objects of a view as stored, with the names of the elements they show. */
async function objectsOf(request: APIRequestContext, viewId: string) {
  const answer = await request.get(`/api/models/${modelId}/views/${viewId}`);
  const { view, concepts } = (await answer.json()) as {
    view: { children?: StoredObject[] };
    concepts: { id: string; name: string }[];
  };
  return (view.children ?? []).map((child) => ({
    ...child,
    name: concepts.find((concept) => concept.id === child.archimateElement)?.name,
  }));
}

/** The stored object of the view that shows the element with this name. */
async function objectNamed(request: APIRequestContext, viewId: string, name: string) {
  return (await objectsOf(request, viewId)).find((object) => object.name === name);
}

/** A point of a view's canvas, from its top left. */
async function onCanvas(page: Page, viewId: string, x: number, y: number): Promise<ScreenPoint> {
  const box = await boxOf(viewCanvas(page, viewId));
  return { x: box.x + x, y: box.y + y };
}

/** A point near the right edge of a figure, away from a connection through its middle. */
async function rightOf(page: Page, viewId: string, text: string): Promise<ScreenPoint> {
  const box = await boxOf(figure(page, viewId, text));
  return { x: box.x + box.width - 16, y: box.y + box.height / 2 };
}

/** Adds the element of the model with this name at a point, through the picker. */
async function addExisting(page: Page, at: ScreenPoint, name: string, type: string) {
  await doubleTap(page, at);
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await expect(picker).toBeVisible();
  await picker.getByRole('searchbox').fill(name);
  await picker.getByRole('button', { name: `${name}, ${type}`, exact: true }).tap();
  await expect(picker).toBeHidden();
  await expect(figure(page, VIEW, name)).toBeVisible();
}

/** The action of a menu, which a phone shows as a sheet. */
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

/** The menu of a figure, by a long press beside a connection through its middle. */
async function menuOf(page: Page, viewId: string, text: string) {
  await longPress(page, await rightOf(page, viewId, text));
}

async function openView(page: Page, viewId: string) {
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${viewId}`);
  await expect(viewCanvas(page, viewId)).toBeVisible();
}

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await createView(request, VIEW, 'Touch style');
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await openView(page, VIEW);
  await addExisting(page, await onCanvas(page, VIEW, 40, 40), 'Client', 'Business Actor');
  await addExisting(page, await onCanvas(page, VIEW, 90, 220), 'Insurant', 'Business Role');
});

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('colours an element, copies its style to another, aligns them, and orders them', async ({
  page,
  request,
}) => {
  // `Style` in the action bar opens the sheet at its Style tab; the fill colour applies.
  await tap(page, await rightOf(page, VIEW, 'Client'));
  await page
    .getByRole('toolbar', { name: 'Actions of Client' })
    .getByRole('button', { name: 'Style' })
    .tap();
  const sheet = page.getByRole('complementary', { name: 'Details' });
  await expect(sheet.getByRole('button', { name: 'Style', pressed: true })).toBeVisible();
  await keepsTheStoredStyle(page, {
    opacity: sheet.getByLabel('Fill Opacity', { exact: true }),
    colour: sheet.getByLabel('Fill Colour', { exact: true }),
  });
  await sheet.getByLabel('Fill Colour', { exact: true }).fill('#ff8800');
  await expect
    .poll(async () => (await objectNamed(request, VIEW, 'Client'))?.fillColor)
    .toBe('#ff8800');
  // Default takes the colour away again, and the Details tab shows the element's fields.
  await sheet.getByRole('button', { name: 'Default Fill Colour' }).tap();
  await expect
    .poll(async () => (await objectNamed(request, VIEW, 'Client'))?.fillColor ?? null)
    .toBeNull();
  // Once the view is read again, the swatch shows the default, and Default has nothing to do.
  await expect(sheet.getByRole('button', { name: 'Default Fill Colour' })).toBeDisabled();
  await sheet.getByLabel('Fill Colour', { exact: true }).fill('#ff8800');
  await expect
    .poll(async () => (await objectNamed(request, VIEW, 'Client'))?.fillColor)
    .toBe('#ff8800');
  await detailsRead(sheet);
  await sheet.getByRole('button', { name: 'Hide the details' }).tap();

  // Copy Style of Client, Paste Style on Insurant.
  await menuOf(page, VIEW, 'Client');
  await menuItem(page, 'Copy Style').tap();
  await menuOf(page, VIEW, 'Insurant');
  await menuItem(page, 'Paste Style').tap();
  await expect
    .poll(async () => (await objectNamed(request, VIEW, 'Insurant'))?.fillColor)
    .toBe('#ff8800');

  // Both selected, `Align…` in the action bar lines Insurant up with Client's left edge, the
  // primary selection.
  await tap(page, await onCanvas(page, VIEW, 320, 440));
  await longPress(page, await onCanvas(page, VIEW, 320, 440));
  await menuItem(page, 'Select Several').tap();
  await tap(page, await rightOf(page, VIEW, 'Client'));
  await tap(page, await rightOf(page, VIEW, 'Insurant'));
  const several = page.getByRole('toolbar', { name: 'Actions of 2 selected objects' });
  await expect(several).toBeVisible();
  await several.getByRole('button', { name: 'Align…' }).tap();
  await menuItem(page, 'Align Left').tap();
  await expect
    .poll(async () => {
      const client = await objectNamed(request, VIEW, 'Client');
      const insurant = await objectNamed(request, VIEW, 'Insurant');
      return client?.bounds?.x !== undefined && insurant?.bounds?.x === client.bounds.x;
    })
    .toBe(true);
  await page.getByRole('button', { name: 'Done' }).tap();

  // Order ▸ Bring to Front puts Client, the first child, last.
  await tap(page, await rightOf(page, VIEW, 'Client'));
  await menuOf(page, VIEW, 'Client');
  await menuItem(page, 'Order…').tap();
  await menuItem(page, 'Bring to Front').tap();
  await expect
    .poll(async () => (await objectsOf(request, VIEW)).map((object) => object.name))
    .toEqual(['Insurant', 'Client']);
});

test('applies what is typed in the sheet to its object at a tap on another figure or an empty spot (#571)', async ({
  page,
  request,
}) => {
  // An opacity typed for Client, with a tap on Insurant and no Enter.
  await tap(page, await rightOf(page, VIEW, 'Client'));
  await page
    .getByRole('toolbar', { name: 'Actions of Client' })
    .getByRole('button', { name: 'Style' })
    .tap();
  const sheet = page.getByRole('complementary', { name: 'Details' });
  const opacity = sheet.getByLabel('Fill Opacity', { exact: true });
  await opacity.tap();
  await opacity.fill('100');
  await tap(page, await rightOf(page, VIEW, 'Insurant'));
  await expect(sheet.getByRole('heading', { name: /^Insurant/ })).toBeVisible();
  await expect(opacity).toHaveValue('255');
  await expect.poll(async () => (await objectNamed(request, VIEW, 'Client'))?.alpha).toBe(100);
  expect((await objectNamed(request, VIEW, 'Insurant'))?.alpha ?? 255).toBe(255);

  // A name typed for Insurant, with a tap on an empty spot, after which the sheet shows the view.
  await sheet.getByRole('button', { name: 'Details', exact: true }).tap();
  await detailsRead(sheet);
  const name = sheet.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).toHaveValue('Insurant');
  await name.tap();
  await name.fill('Policyholder');
  await tap(page, await onCanvas(page, VIEW, 12, 12));
  await expect(sheet.getByRole('heading', { name: 'Touch style' })).toBeVisible();
  await expect(name).toHaveValue('Touch style');
  await expect(figure(page, VIEW, 'Policyholder')).toBeVisible();
  await expect
    .poll(async () => (await objectsOf(request, VIEW)).map((object) => object.name))
    .toEqual(['Client', 'Policyholder']);

  // Each was made once: one undo takes each back.
  await page.getByRole('button', { name: 'Undo Rename', exact: true }).tap();
  await expect(figure(page, VIEW, 'Insurant')).toBeVisible();
  await page.getByRole('button', { name: 'Undo Change Opacity', exact: true }).tap();
  await expect
    .poll(async () => (await objectNamed(request, VIEW, 'Client'))?.alpha ?? 255)
    .toBe(255);

  // The name of the view, with a tap on an empty spot, after which the sheet still shows the view (#663).
  await name.tap();
  await name.fill('Typed name');
  await tap(page, await onCanvas(page, VIEW, 12, 12));
  await expect(name).not.toBeFocused();
  await expect(name).toHaveValue('Typed name');
  await expect(
    page.getByRole('button', { name: 'Archisurance, Typed name: Choose a View' }),
  ).toBeVisible();
  await expect
    .poll(async () => (await objectsOf(request, VIEW)).map((object) => object.name))
    .toEqual(['Client', 'Insurant']);
});

test('copies and pastes an element within a view and into another view', async ({
  page,
  request,
}) => {
  await createView(request, OTHER, 'Touch paste');
  // Copy in Client's menu; Paste in the menu of an empty spot puts the copy there.
  await menuOf(page, VIEW, 'Client');
  await menuItem(page, 'Copy').tap();
  // The copy is held once the app-api has read it.
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('webarchi.clipboard') !== null))
    .toBe(true);
  await longPress(page, await onCanvas(page, VIEW, 260, 380));
  await menuItem(page, 'Paste').tap();
  await expect.poll(async () => (await objectsOf(request, VIEW)).length).toBe(3);

  // In another view, Paste adds an object of Client.
  await openView(page, OTHER);
  await longPress(page, await onCanvas(page, OTHER, 60, 60));
  await menuItem(page, 'Paste').tap();
  await expect
    .poll(async () => (await objectsOf(request, OTHER)).map((object) => object.name))
    .toEqual(['Client']);
  await expect(figure(page, OTHER, 'Client')).toBeVisible();
});

test("the canvas's menu holds the grid's settings and the view's router", async ({
  page,
  request,
}) => {
  await longPress(page, await onCanvas(page, VIEW, 320, 440));
  await menuItem(page, 'Grid and Snapping…').tap();
  const grid = page.getByRole('menuitemcheckbox', { name: 'Grid Visible' });
  const visible = await grid.getAttribute('aria-checked');
  await grid.tap();
  await longPress(page, await onCanvas(page, VIEW, 320, 440));
  await menuItem(page, 'Grid and Snapping…').tap();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Grid Visible' })).toHaveAttribute(
    'aria-checked',
    visible === 'true' ? 'false' : 'true',
  );
  await page.keyboard.press('Escape');

  await longPress(page, await onCanvas(page, VIEW, 320, 440));
  await menuItem(page, 'Connection Router…').tap();
  await page.getByRole('menuitemradio', { name: 'Manhattan' }).tap();
  await expect
    .poll(async () => {
      const answer = await request.get(`/api/models/${modelId}/views/${VIEW}`);
      const { view } = (await answer.json()) as { view: { connectionRouterType?: number } };
      return view.connectionRouterType;
    })
    .toBe(2);
});
