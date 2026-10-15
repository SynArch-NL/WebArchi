// Drawing connections in a view (iteration 12): the relationship tools and the Connection tool of
// the palette, click and click or a drag, Archi's question about an existing relationship, a
// connection from an object to itself, and where a connection may not go; moving an end of a
// connection and turning it round; the router of the view, and the fan of straight connections
// between the same ends; on a copy of Archisurance that each test imports and deletes again,
// never on the demo model.

import { expect, test, type Locator, type Page } from '@playwright/test';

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

/** The drawn connections of the view. */
const connections = (page: Page) =>
  viewCanvas(page, LAYERED).locator(':scope > g > g:nth-child(2) > g');

/** The middle of a figure, on the page. */
async function middleOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('The figure has no box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A tool of the palette, by its name. */
const tool = (page: Page, name: string) =>
  page.getByRole('complementary', { name: 'Palette' }).getByRole('button', { name, exact: true });

test('draws an association by a click and a click, undoes and redoes it, and the export passes the checker', async ({
  page,
  request,
}) => {
  const before = await connections(page).count();
  await tool(page, 'Association relation').click();
  await expect(tool(page, 'Association relation')).toHaveAttribute('aria-pressed', 'true');
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const archisurance = await middleOf(figure(page, LAYERED, 'Archisurance'));
  await page.mouse.click(client.x, client.y);
  await page.mouse.move(archisurance.x, archisurance.y, { steps: 4 });
  // The target where it may end shows the highlight of a drop target.
  await expect(viewCanvas(page, LAYERED).locator('[data-connect-target]')).toHaveCount(1);
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(connections(page)).toHaveCount(before + 1);
  // The tool returns to selection, and the new connection is selected.
  await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
  await expect(viewCanvas(page, LAYERED).locator('[data-handle]')).not.toHaveCount(0);
  await page.getByRole('button', { name: 'Undo Create Connection' }).click();
  await expect(connections(page)).toHaveCount(before);
  await page.getByRole('button', { name: 'Redo Create Connection' }).click();
  await expect(connections(page)).toHaveCount(before + 1);
  await exportPassesTheChecker(request, modelId);
});

test('draws by a drag, keeps the tool with Shift, and loops a connection from an object to itself', async ({
  page,
}) => {
  const before = await connections(page).count();
  await tool(page, 'Association relation').click({ modifiers: ['Shift'] });
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const archisurance = await middleOf(figure(page, LAYERED, 'Archisurance'));
  await page.mouse.move(client.x, client.y);
  await page.mouse.down();
  await page.mouse.move(archisurance.x, archisurance.y, { steps: 6 });
  await page.mouse.up();
  await expect(connections(page)).toHaveCount(before + 1);
  await expect(tool(page, 'Association relation')).toHaveAttribute('aria-pressed', 'true');
  // A click and a click on the same figure: a loop with the three bendpoints of a new one.
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(client.x, client.y);
  await expect(connections(page)).toHaveCount(before + 2);
  // Selected, it shows its two ends and a move handle at each of its three bendpoints.
  await expect(viewCanvas(page, LAYERED).locator('[data-handle]')).toHaveCount(2);
  await expect(viewCanvas(page, LAYERED).locator('[data-bendpoint="move"]')).toHaveCount(3);
});

test('asks whether to show an existing relationship of the type, or to create another', async ({
  page,
}) => {
  const before = await connections(page).count();
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const insurant = await middleOf(figure(page, LAYERED, 'Insurant'));
  // Client is assigned to Insurant already: Select shows that relationship once more.
  await tool(page, 'Assignment relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(insurant.x, insurant.y);
  const question = page.getByRole('dialog', { name: 'New Connection' });
  await expect(question).toContainText(
    "A relationship of this type already exists between 'Client' and 'Insurant'.",
  );
  await expect(question.getByRole('option')).toHaveCount(1);
  await question.getByRole('button', { name: 'Select' }).click();
  await expect(connections(page)).toHaveCount(before + 1);
  // New creates another relationship of the type.
  await tool(page, 'Assignment relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(insurant.x, insurant.y);
  await expect(question.getByRole('option')).toHaveCount(1);
  await question.getByRole('button', { name: 'New' }).click();
  await expect(connections(page)).toHaveCount(before + 2);
  // The next time there are two to choose from.
  await tool(page, 'Assignment relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(insurant.x, insurant.y);
  await expect(question.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(connections(page)).toHaveCount(before + 3);
});

test('draws a plain connection from a group, and nothing where the rules do not allow it', async ({
  page,
}) => {
  const before = await connections(page).count();
  const group = figure(page, LAYERED, 'External Business Services');
  const groupBox = await group.boundingBox();
  if (groupBox === null) {
    throw new Error('The group has no box');
  }
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  await tool(page, 'Connection').click();
  // On the group's label: the group reaches under the palette.
  await page.mouse.click(groupBox.x + 20, groupBox.y + 8);
  await page.mouse.click(client.x, client.y);
  await expect(connections(page)).toHaveCount(before + 1);
  // An access from an actor to a role: the pointer is "not allowed", and nothing is made.
  const insurant = await middleOf(figure(page, LAYERED, 'Insurant'));
  await tool(page, 'Access relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.move(insurant.x, insurant.y, { steps: 4 });
  await expect(viewCanvas(page, LAYERED)).toHaveCSS('cursor', 'not-allowed');
  await expect(viewCanvas(page, LAYERED).locator('[data-connect-target]')).toHaveCount(0);
  await page.mouse.click(insurant.x, insurant.y);
  await expect(tool(page, 'Select')).toHaveAttribute('aria-pressed', 'true');
  await expect(connections(page)).toHaveCount(before + 1);
});

test('the Magic Connector draws to a figure with a menu of the valid types, and creates a new element on empty space', async ({
  page,
  request,
}) => {
  const before = await connections(page).count();
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const insurer = await middleOf(figure(page, LAYERED, 'Insurer'));
  // To a figure: the valid types forward, then in reverse.
  await tool(page, 'Magic Connector').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(insurer.x, insurer.y);
  const menu = page.getByRole('menu', { name: 'Magic Connector' });
  await expect(menu.getByRole('menuitem', { name: 'Assigned to' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Associated from' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Assigned to' }).click();
  await expect(connections(page)).toHaveCount(before + 1);
  await expect(page.getByRole('button', { name: 'Undo Create Connection' })).toBeVisible();

  // On empty space below the groups: relationships first, then a layer, then an element type.
  const canvas = await viewCanvas(page, LAYERED).boundingBox();
  if (canvas === null) {
    throw new Error('The view has no box');
  }
  const empty = { x: canvas.x + 640, y: canvas.y + 150 };
  await tool(page, 'Magic Connector').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(empty.x, empty.y);
  // A click opens a submenu, as the keys and the pointer do.
  await menu.getByRole('menuitem', { name: 'Associated to' }).click();
  // A submenu's name ends in its mark.
  await page.getByRole('menuitem', { name: /^Business\W*$/ }).click();
  await page.getByRole('menuitem', { name: 'Business Object' }).click();
  // The new element's name is edited at once, as Archi does.
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeFocused();
  await editor.fill('Claim Form');
  await editor.press('Enter');
  await expect(figure(page, LAYERED, 'Claim Form')).toBeVisible();
  await expect(connections(page)).toHaveCount(before + 2);
  await page.getByRole('button', { name: 'Undo Rename' }).click();
  await page.getByRole('button', { name: 'Undo Create Element' }).click();
  await expect(figure(page, LAYERED, 'Claim Form')).toHaveCount(0);
  await expect(connections(page)).toHaveCount(before + 1);

  // With Ctrl, the elements first.
  await tool(page, 'Magic Connector').click();
  await page.mouse.click(client.x, client.y);
  await page.keyboard.down('Control');
  await page.mouse.click(empty.x, empty.y);
  await page.keyboard.up('Control');
  await expect(menu.getByRole('menuitem').first()).toHaveText(/Strategy/);
  await page.keyboard.press('Escape');
  await expect(connections(page)).toHaveCount(before + 1);
  await exportPassesTheChecker(request, modelId);
});

test('adds, moves, and deletes the bendpoints of a selected connection, each with its undo', async ({
  page,
  request,
}) => {
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const archisurance = await middleOf(figure(page, LAYERED, 'Archisurance'));
  await tool(page, 'Association relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(page.getByRole('button', { name: 'Undo Create Connection' })).toBeVisible();
  const canvas = viewCanvas(page, LAYERED);
  const handle = (kind: 'create' | 'move') => canvas.locator(`[data-bendpoint="${kind}"]`);
  // The new connection is selected: one segment, one creation handle in its middle.
  await expect(handle('create')).toHaveCount(1);
  await expect(handle('move')).toHaveCount(0);

  // A drag of the middle adds a bendpoint there.
  const middle = await middleOf(handle('create').first());
  await drag(page, middle, { x: middle.x - 120, y: middle.y + 40 });
  await expect(page.getByRole('button', { name: 'Undo Create Bendpoint' })).toBeVisible();
  await expect(handle('move')).toHaveCount(1);
  await expect(handle('create')).toHaveCount(2);

  // A drag of the bendpoint moves it.
  const bendpoint = await middleOf(handle('move').first());
  await drag(page, bendpoint, { x: bendpoint.x - 60, y: bendpoint.y });
  await expect(page.getByRole('button', { name: 'Undo Move Bendpoint' })).toBeVisible();
  await expect(handle('move')).toHaveCount(1);

  // Delete Bendpoints in the menu takes it away.
  const moved = await middleOf(handle('move').first());
  await page.mouse.click(moved.x, moved.y, { button: 'right' });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: 'Delete Bendpoints' })
    .click();
  await expect(page.getByRole('button', { name: 'Undo Delete Bendpoints' })).toBeVisible();
  await expect(handle('move')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo Delete Bendpoints' }).click();
  await expect(handle('move')).toHaveCount(1);
  await exportPassesTheChecker(request, modelId);
});

test('moves the target of a connection after the warning for other views, and turns a connection round, each with its undo', async ({
  page,
  request,
}) => {
  const canvas = viewCanvas(page, LAYERED);
  // Accept triggers Valuate, in this view and in two others.
  const triggering = canvas.locator('[data-id="4142"]');
  const valuate = await middleOf(figure(page, LAYERED, 'Valuate'));
  const pay = await middleOf(figure(page, LAYERED, 'Pay'));
  const selectTriggering = async () => {
    const middle = await middleOf(triggering);
    await page.mouse.click(middle.x, middle.y);
    await expect(canvas.locator('[data-handle]')).toHaveCount(2);
  };
  /** The end handle nearest to a point. */
  const handleNear = async (point: { x: number; y: number }) => {
    const ends = await Promise.all(
      (await canvas.locator('[data-handle]').all()).map((each) => middleOf(each)),
    );
    const distance = (end: { x: number; y: number }) =>
      Math.hypot(end.x - point.x, end.y - point.y);
    const nearest = ends.sort((one, other) => distance(one) - distance(other))[0];
    if (nearest === undefined) {
      throw new Error('The connection has no end handles');
    }
    return nearest;
  };
  /** The names of the ends of the relationship, source first. */
  const ends = async () => {
    const response = await request.get(`/api/models/${modelId}/concepts/659`);
    expect(response.ok()).toBe(true);
    const concept = (await response.json()) as {
      source?: { name: string };
      target?: { name: string };
    };
    return [concept.source?.name, concept.target?.name];
  };
  const reachesPay = async () => {
    const box = await triggering.boundingBox();
    return box !== null && box.x + box.width > valuate.x + 40;
  };

  // A drag of its target to Pay asks first; Cancel leaves it.
  await selectTriggering();
  const target = await handleNear(valuate);
  await drag(page, target, pay);
  const warning = page.getByRole('dialog', { name: 'Reconnect' });
  await expect(warning).toContainText('This connection is used in one or more Views');
  await warning.getByRole('button', { name: 'No' }).click();
  await expect(warning).toHaveCount(0);
  expect(await reachesPay()).toBe(false);
  expect(await ends()).toEqual(['Accept', 'Valuate']);

  // Confirmed, the connection ends at Pay, and the undo takes it back.
  await selectTriggering();
  await drag(page, await handleNear(valuate), pay);
  await warning.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByRole('button', { name: 'Undo Change Target Connection' })).toBeVisible();
  await expect.poll(reachesPay).toBe(true);
  expect(await ends()).toEqual(['Accept', 'Pay']);
  await page.getByRole('button', { name: 'Undo Change Target Connection' }).click();
  await expect.poll(reachesPay).toBe(false);
  expect(await ends()).toEqual(['Accept', 'Valuate']);

  // Invert Connection Direction turns it round.
  await selectTriggering();
  const middle = await middleOf(triggering);
  await page.mouse.click(middle.x, middle.y, { button: 'right' });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: 'Invert Connection Direction' })
    .click();
  await expect(
    page.getByRole('button', { name: 'Undo Invert Connection Direction' }),
  ).toBeVisible();
  expect(await ends()).toEqual(['Valuate', 'Accept']);
  await exportPassesTheChecker(request, modelId);
  await page.getByRole('button', { name: 'Undo Invert Connection Direction' }).click();
  await expect(
    page.getByRole('button', { name: 'Redo Invert Connection Direction' }),
  ).toBeVisible();
  expect(await ends()).toEqual(['Accept', 'Valuate']);
});

test('switches the router of the view in its menu and its properties, each with its undo, and fans a second connection between the same ends', async ({
  page,
  request,
}) => {
  const canvas = viewCanvas(page, LAYERED);
  const box = await canvas.boundingBox();
  if (box === null) {
    throw new Error('The view has no box');
  }
  // Below the groups, where nothing is drawn.
  const empty = { x: box.x + 640, y: box.y + 150 };
  const handle = (kind: 'create' | 'move') => canvas.locator(`[data-bendpoint="${kind}"]`);
  const openRouter = async () => {
    await page.mouse.click(empty.x, empty.y, { button: 'right' });
    await page
      .getByRole('menu', { name: 'View menu' })
      .getByRole('menuitem', { name: /^Connection Router/ })
      .click();
    return page.getByRole('menu', { name: 'Connection Router' });
  };
  // Accept triggers Valuate, straight; selected, it has one creation handle.
  const triggering = canvas.locator('[data-id="4142"]');
  const selectTriggering = async () => {
    const middle = await middleOf(triggering);
    await page.mouse.click(middle.x, middle.y);
  };
  await selectTriggering();
  await expect(handle('create')).toHaveCount(1);

  // Connection Router ▸ Manhattan: no bendpoint handles under Manhattan.
  let router = await openRouter();
  await expect(router.getByRole('menuitemradio', { name: 'Manual' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await router.getByRole('menuitemradio', { name: 'Manhattan' }).click();
  await expect(page.getByRole('button', { name: 'Undo Connection Router' })).toBeVisible();
  // Once the view is read again under Manhattan, the connection has its ends only.
  await selectTriggering();
  await expect(canvas.locator('[data-handle]')).toHaveCount(2);
  await expect(handle('create')).toHaveCount(0);
  router = await openRouter();
  await expect(router.getByRole('menuitemradio', { name: 'Manhattan' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo Connection Router' }).click();
  await expect(page.getByRole('button', { name: 'Redo Connection Router' })).toBeVisible();

  // The view's properties: Appearance, Connection Router.
  await page.mouse.click(empty.x, empty.y);
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await expect(properties.getByRole('heading', { level: 2, name: 'Layered View' })).toBeVisible();
  await properties.getByRole('tab', { name: 'Appearance' }).click();
  const field = properties.getByLabel('Connection Router:');
  await expect(field).toHaveValue('0');
  await field.selectOption({ label: 'Manhattan' });
  await expect(page.getByRole('button', { name: 'Undo Connection Router' })).toBeVisible();
  await expect(field).toHaveValue('2');
  await page.getByRole('button', { name: 'Undo Connection Router' }).click();
  await expect(field).toHaveValue('0');

  // An association and then a flow from Client to Archisurance, far apart: the flow is the second
  // of the fan and bends, with a creation handle on each of its segments and no move handle, as
  // GEF's automatic bendpoints.
  const before = await connections(page).count();
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const archisurance = await middleOf(figure(page, LAYERED, 'Archisurance'));
  await tool(page, 'Association relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(connections(page)).toHaveCount(before + 1);
  await expect(handle('create')).toHaveCount(1);
  await tool(page, 'Flow relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(connections(page)).toHaveCount(before + 2);
  await expect(handle('create')).toHaveCount(2);
  await expect(handle('move')).toHaveCount(0);
  // A drag of one makes the first bendpoint of the flow.
  const creation = await middleOf(handle('create').first());
  await drag(page, creation, { x: creation.x, y: creation.y + 50 });
  await expect(page.getByRole('button', { name: 'Undo Create Bendpoint' })).toBeVisible();
  await expect(handle('move')).toHaveCount(1);
  await exportPassesTheChecker(request, modelId);
});

/** Drags from one point to another with the mouse, in steps. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}
