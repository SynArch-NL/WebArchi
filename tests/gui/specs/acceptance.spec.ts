// The acceptance of iteration 10 (development plan): the editing flow of the model tree in one
// test (create, rename, move, undo, redo, delete), and the conflict of two browser sessions that
// edit the same object, for an edit and for an undo; and of iteration 11: the editing flow of a
// view in one test with the export checked afterwards, and the conflict of two sessions that move
// the same object; and of iteration 12: the editing of connections in one test (drawing, a
// bendpoint, a reconnect, an inversion, the Magic Connector, the router, and ARM) with the export
// checked afterwards, and the conflict of two sessions that bend the same connection; and of
// iteration 13: the conflict of two sessions that format the same object; and of iteration 14: the
// conflict of two sessions on a Replace All; and of iteration 15: the conflict of two sessions in
// the Specializations Manager. On a copy of Archisurance that the tests import and delete again:
// never on the demo model.

import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
  type Request,
} from '@playwright/test';

import {
  closeFolders,
  deleteModel,
  exportPassesTheChecker,
  importArchisurance,
  MUTATION_HEADERS,
  openFolders,
  openModel,
  propertiesTab,
  treeRow,
} from '../support.ts';

let modelId = '';

test.beforeEach(async ({ request }) => {
  modelId = await importArchisurance(request);
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

/** The ID of a concept of the copy, by its name and type. */
async function idOf(request: APIRequestContext, name: string, type: string): Promise<string> {
  const response = await request.get(
    `/api/models/${modelId}/search?text=${encodeURIComponent(name)}&types=${type}`,
  );
  const { matches } = (await response.json()) as { matches: { id: string; name: string }[] };
  const match = matches.find((each) => each.name === name);
  if (match === undefined) {
    throw new Error(`No ${name}`);
  }
  return match.id;
}

/** The folder that an object is in, by the app-api's tree path; none once it is deleted. */
async function folderOf(page: Page, id: string): Promise<string | undefined> {
  const response = await page.request.get(`/api/models/${modelId}/tree-path/${id}`);
  if (response.status() === 404) {
    return undefined;
  }
  return ((await response.json()) as { path: string[] }).path.at(-1);
}

test('creates, renames, moves, undoes, redoes, and deletes in the model tree', async ({
  page,
  request,
}) => {
  await openModel(page, modelId);
  await openFolders(page, ['Business', 2], ['Functions', 3]);

  // Create: a business function in Functions, renamed in place.
  await treeRow(page, 'Functions', 3).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^New/ }).click();
  await page
    .getByRole('menu', { name: 'New' })
    .getByRole('menuitem', { name: 'Business Function' })
    .click();
  const field = page.getByRole('textbox', { name: 'New name' });
  await expect(field).toHaveValue('Business Function');
  await field.fill('Accept Claims');
  await field.press('Enter');
  await expect(treeRow(page, 'Accept Claims', 4)).toHaveAttribute('aria-selected', 'true');

  // Rename again with F2.
  await page.keyboard.press('F2');
  await page.getByRole('textbox', { name: 'New name' }).fill('Accept Claim Forms');
  await page.keyboard.press('Enter');
  await expect(treeRow(page, 'Accept Claim Forms', 4)).toBeVisible();
  const id = await idOf(request, 'Accept Claim Forms', 'BusinessFunction');
  const functions = await folderOf(page, id);

  // Move: Cut and Paste into Processes.
  await page.keyboard.press('Control+x');
  await treeRow(page, 'Processes', 3).click();
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'Undo Move Element' })).toBeEnabled();
  await expect.poll(() => folderOf(page, id)).not.toBe(functions);
  const processes = await folderOf(page, id);

  // Undo the move, then redo it.
  await page.getByRole('button', { name: 'Undo Move Element' }).click();
  await expect.poll(() => folderOf(page, id)).toBe(functions);
  await page.getByRole('button', { name: 'Redo Move Element' }).click();
  await expect.poll(() => folderOf(page, id)).toBe(processes);

  // Delete, with the question answered by the keyboard: Yes has the focus, and Enter is its own.
  await treeRow(page, 'Accept Claim Forms', 4).click();
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete' });
  await expect(dialog).toContainText('Are you sure you want to delete the selected element(s)?');
  await expect(dialog.getByRole('button', { name: 'Yes' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => folderOf(page, id)).toBeUndefined();
  await expect(treeRow(page, 'Accept Claim Forms', 4)).toHaveCount(0);

  // The whole history undone, back to the model as it was imported. The stack runs the steps in
  // turn, so a click while one runs undoes the one below it.
  for (const label of [
    'Undo Delete Element',
    'Undo Move Element',
    'Undo Rename',
    'Undo Rename',
    'Undo New Element',
  ]) {
    await page.getByRole('button', { name: label }).click();
  }
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect.poll(() => folderOf(page, id)).toBeUndefined();
});

/** A second browser session on the same model, as another user would have it. */
async function secondSession(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext(baseURL === undefined ? {} : { baseURL });
  return context.newPage();
}

async function selectClientIn(page: Page): Promise<void> {
  await openModel(page, modelId);
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
}

test('two sessions edit the same concept: the later edit and an undo meet the conflict', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await secondSession(browser, baseURL);
  try {
    await selectClientIn(page);
    await selectClientIn(other);
    await propertiesTab(page, 'Main').click();
    await propertiesTab(other, 'Main').click();

    // The first session renames Client.
    const name = page.getByRole('textbox', { name: 'Name:' });
    await name.fill('Client of Archisurance');
    await name.press('Enter');
    await expect(treeRow(page, 'Client of Archisurance', 4)).toBeVisible();

    // The second session still shows Client: its rename meets the change of the first.
    const otherName = other.getByRole('textbox', { name: 'Name:' });
    await expect(otherName).toHaveValue('Client');
    await otherName.fill('Customer of Archisurance');
    await otherName.press('Enter');
    const notice = other.getByRole('region', { name: 'Messages' }).getByRole('alert');
    await expect(notice).toContainText(
      'Rename was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    // It has read the model again: the name of the first session shows, and nothing to undo.
    await expect(otherName).toHaveValue('Client of Archisurance');
    await expect(other.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // Now the second session renames it on the version it read again.
    await otherName.fill('Customer of Archisurance');
    await otherName.press('Enter');
    await expect(other.getByRole('button', { name: 'Undo Rename' })).toBeEnabled();

    // The undo of the first session meets the change of the second, and leaves the history.
    await page.getByRole('button', { name: 'Undo Rename' }).click();
    await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Undo Rename was not possible, so it has left the undo history: what it changes was changed since it was read, perhaps by someone else',
    );
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(name).toHaveValue('Customer of Archisurance');
  } finally {
    await other.context().close();
  }
});

/** The figures of the Layered View, by their text. */
const figureIn = (page: Page, text: string) =>
  page
    .locator('[data-view="4056"] > svg')
    .locator(':scope > g > g:first-child > g')
    .filter({ hasText: new RegExp(`^${text}$`) })
    .first();

/** Drags from one point to another with the mouse, in steps. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test('edits a view: adds, moves, nests, resizes, orders, renames, and deletes, with undo and redo, and the export passes the checker', async ({
  page,
  request,
}) => {
  // The view is read again after every edit; a read that lands during the next gesture cancels
  // that gesture (ADR-0008), so each gesture starts once no request is under way for a while.
  const settled = quietOf(page);
  await openModel(page, modelId);
  // The view first: the tree is virtualised, and the open Actors folder pushes the Views down.
  await treeRow(page, 'Layered View', 3).dblclick();
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  const canvas = page.locator('[data-view="4056"] > svg');
  await expect(figureIn(page, 'Client')).toBeVisible();
  const box = await canvas.boundingBox();
  if (box === null) {
    throw new Error('The view has no box');
  }
  const undo = (label: string) => page.getByRole('button', { name: `Undo ${label}` });

  // Add: a new Business Role from the palette, named at once; and Customer from the tree.
  await page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Business Role' })
    .click();
  // Well left of the palette, so that the move and the resize below stay within the canvas.
  await page.mouse.click(box.x + box.width - 360, box.y + box.height - 90);
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toHaveValue('Business Role');
  await editor.fill('Agent');
  await editor.press('Enter');
  const agent = figureIn(page, 'Agent');
  await expect(agent).toBeVisible();
  await treeRow(page, 'Customer', 4).dragTo(canvas, {
    targetPosition: { x: box.width - 520, y: box.height - 90 },
  });
  const customer = figureIn(page, 'Customer');
  await expect(customer).toBeVisible();
  await expect(undo('Add Elements')).toBeVisible();
  await settled();

  // Move: Agent 60 to the right; resize: Agent by its east handle.
  const placeOf = (text: string) => figureIn(page, text).getAttribute('transform');
  const agentBefore = await placeOf('Agent');
  const agentBox = await agent.boundingBox();
  if (agentBox === null) {
    throw new Error('Agent has no box');
  }
  await drag(
    page,
    { x: agentBox.x + agentBox.width / 2, y: agentBox.y + agentBox.height / 2 },
    { x: agentBox.x + agentBox.width / 2 + 60, y: agentBox.y + agentBox.height / 2 },
  );
  await expect(undo('Move/Resize')).toBeVisible();
  const agentMoved = await placeOf('Agent');
  expect(agentMoved).not.toBe(agentBefore);
  // The view is read again after the move; the handles are measured once it is drawn again.
  await expect(agent).toHaveAttribute('transform', agentMoved ?? '');
  await settled();
  await agent.click({ position: { x: 8, y: 30 } });
  const widthOf = async () => Math.round((await agent.boundingBox())?.width ?? 0);
  const widthBefore = await widthOf();
  const handles = canvas.locator('[data-handle="primary"]');
  await expect(handles).toHaveCount(8);
  const east = await handles.nth(4).boundingBox();
  if (east === null) {
    throw new Error('No east handle');
  }
  await drag(
    page,
    { x: east.x + east.width / 2, y: east.y + east.height / 2 },
    { x: east.x + east.width / 2 + 36, y: east.y + east.height / 2 },
  );
  await expect.poll(widthOf).toBeGreaterThan(widthBefore + 20);
  await settled();

  // Nest: Customer into the group External Business Services, shown as a drop target.
  const services = figureIn(page, 'External Business Services');
  const servicesBox = await services.boundingBox();
  const customerBox = await customer.boundingBox();
  if (servicesBox === null || customerBox === null) {
    throw new Error('No boxes');
  }
  await drag(
    page,
    { x: customerBox.x + 10, y: customerBox.y + 10 },
    { x: servicesBox.x + servicesBox.width - 60, y: servicesBox.y + 40 },
  );
  await expect(undo('Move/Resize')).toBeVisible();
  const order = async () =>
    canvas
      .locator(':scope > g > g:first-child > g')
      .evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));
  await expect
    .poll(async () => {
      const now = await order();
      return now.indexOf('External Business Services') < now.indexOf('Customer');
    })
    .toBe(true);

  // Order: Client to the back of its group; rename: Agent to Broker with F2.
  const client = figureIn(page, 'Client');
  await client.click({ button: 'right', position: { x: 8, y: 30 } });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: /^Order/ })
    .click();
  await page
    .getByRole('menu', { name: 'Order' })
    .getByRole('menuitem', { name: 'Send to Back' })
    .click();
  await expect(undo('Send to Back')).toBeVisible();
  await agent.click({ position: { x: 8, y: 30 } });
  await page.keyboard.press('F2');
  await expect(editor).toHaveValue('Agent');
  await editor.fill('Broker');
  await editor.press('Enter');
  await expect(figureIn(page, 'Broker')).toBeVisible();
  // The Business folder's own elements come after its open Actors folder, beyond the rendered rows.
  await closeFolders(page, ['Actors', 3]);
  await expect(treeRow(page, 'Broker', 3)).toBeVisible();

  // Delete from the view, undo it, and redo it; then undo the rename too.
  await figureIn(page, 'Broker').click({ position: { x: 8, y: 30 } });
  await page.keyboard.press('Delete');
  await expect(figureIn(page, 'Broker')).toHaveCount(0);
  await undo('Delete from View').click();
  await expect(figureIn(page, 'Broker')).toBeVisible();
  await page.getByRole('button', { name: 'Redo Delete from View' }).click();
  await expect(figureIn(page, 'Broker')).toHaveCount(0);
  await undo('Delete from View').click();
  await undo('Rename').click();
  await expect(figureIn(page, 'Agent')).toBeVisible();

  // The export of what is left imports again: Archi's checker accepts it.
  await exportPassesTheChecker(request, modelId);
});

test('two sessions move the same object: the later move meets the conflict, and the view is read again', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await secondSession(browser, baseURL);
  try {
    for (const session of [page, other]) {
      await openModel(session, modelId);
      await treeRow(session, 'Layered View', 3).dblclick();
      await expect(figureIn(session, 'Client')).toBeVisible();
    }
    const centreOf = async (session: Page) => {
      const box = await figureIn(session, 'Client').boundingBox();
      if (box === null) {
        throw new Error('Client has no box');
      }
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // The first session moves Client down; the second still shows it where it was.
    const first = await centreOf(page);
    await drag(page, first, { x: first.x, y: first.y + 36 });
    await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
    const moved = await figureIn(page, 'Client').getAttribute('transform');
    const stale = await figureIn(other, 'Client').getAttribute('transform');
    expect(stale).not.toBe(moved);

    // The second session's move meets the change: the notice, and the view read again.
    const second = await centreOf(other);
    await drag(other, second, { x: second.x + 36, y: second.y });
    await expect(other.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Move/Resize was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    await expect(figureIn(other, 'Client')).toHaveAttribute('transform', moved ?? '');
    await expect(other.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // On the version read again, the second session's move goes through.
    const again = await centreOf(other);
    await drag(other, again, { x: again.x + 36, y: again.y });
    await expect(other.getByRole('button', { name: 'Undo Move/Resize' })).toBeEnabled();
  } finally {
    await other.context().close();
  }
});

/**
 * Waits until no request of a page has been under way for a while: the view is read again after
 * every edit, and a read that lands during the next gesture would cancel that gesture (ADR-0008).
 * (Playwright's `waitForLoadState('networkidle')` would not do: it answers at once once the page
 * has loaded.) Made before the page opens anything, so that it sees every request start. The
 * requests are kept by identity, not counted: a request that started before would otherwise end
 * below zero, and the page would never be quiet.
 */
function quietOf(page: Page): () => Promise<void> {
  const underWay = new Set<Request>();
  page.on('request', (started) => {
    underWay.add(started);
  });
  const done = (ended: Request) => {
    underWay.delete(ended);
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return async () => {
    for (let quiet = 0; quiet < 3;) {
      await page.waitForTimeout(100);
      quiet = underWay.size === 0 ? quiet + 1 : 0;
    }
  };
}

/** The middle of what a locator finds, on the page. */
async function middleOf(locator: ReturnType<Page['locator']>) {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error('It has no box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('edits the connections of a view: draws, bends, reconnects, inverts, the Magic Connector, the router, and ARM, each undone in turn, and the export passes the checker', async ({
  page,
  request,
}) => {
  const settled = quietOf(page);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  const canvas = page.locator('[data-view="4056"] > svg');
  await expect(figureIn(page, 'Client')).toBeVisible();
  const undo = (label: string) => page.getByRole('button', { name: `Undo ${label}` });
  const tool = (name: string) =>
    page.getByRole('complementary', { name: 'Palette' }).getByRole('button', { name, exact: true });
  const handle = (kind: 'create' | 'move') => canvas.locator(`[data-bendpoint="${kind}"]`);
  const box = await canvas.boundingBox();
  if (box === null) {
    throw new Error('The view has no box');
  }
  const client = await middleOf(figureIn(page, 'Client'));
  const archisurance = await middleOf(figureIn(page, 'Archisurance'));
  const insurer = await middleOf(figureIn(page, 'Insurer'));

  // Draw: an association from Client to Archisurance, selected once made.
  await tool('Association relation').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(undo('Create Connection')).toBeVisible();
  await expect(handle('create')).toHaveCount(1);
  await settled();

  // A bendpoint in its middle.
  const middle = await middleOf(handle('create').first());
  await drag(page, middle, { x: middle.x, y: middle.y + 60 });
  await expect(undo('Create Bendpoint')).toBeVisible();
  await expect(handle('move')).toHaveCount(1);
  await settled();

  // Its target from Archisurance to Insurer: no other view shows it, so no warning.
  const ends = await Promise.all(
    (await canvas.locator('[data-handle]').all()).map((each) => middleOf(each)),
  );
  const target = ends.sort(
    (one, other) =>
      Math.hypot(one.x - archisurance.x, one.y - archisurance.y) -
      Math.hypot(other.x - archisurance.x, other.y - archisurance.y),
  )[0];
  if (target === undefined) {
    throw new Error('The connection has no ends');
  }
  await drag(page, target, insurer);
  await expect(undo('Change Target Connection')).toBeVisible();
  await settled();

  // Turned round, from its bendpoint's menu.
  const bendpoint = await middleOf(handle('move').first());
  await page.mouse.click(bendpoint.x, bendpoint.y, { button: 'right' });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: 'Invert Connection Direction' })
    .click();
  await expect(undo('Invert Connection Direction')).toBeVisible();
  await settled();

  // The Magic Connector from Client to Insurer: Assigned to.
  await tool('Magic Connector').click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(insurer.x, insurer.y);
  await page
    .getByRole('menu', { name: 'Magic Connector' })
    .getByRole('menuitem', { name: 'Assigned to' })
    .click();
  await expect(undo('Create Connection')).toBeVisible();
  await settled();

  // The router: Manhattan.
  const empty = { x: box.x + 640, y: box.y + 150 };
  await page.mouse.click(empty.x, empty.y, { button: 'right' });
  await page
    .getByRole('menu', { name: 'View menu' })
    .getByRole('menuitem', { name: /^Connection Router/ })
    .click();
  await page
    .getByRole('menu', { name: 'Connection Router' })
    .getByRole('menuitemradio', { name: 'Manhattan' })
    .click();
  await expect(undo('Connection Router')).toBeVisible();
  await settled();

  // ARM: Customer Information Service moved into Handle Claim, which realizes it.
  const handleClaim = await figureIn(page, 'Handle Claim').boundingBox();
  if (handleClaim === null) {
    throw new Error('Handle Claim has no box');
  }
  await drag(page, await middleOf(canvas.locator('[data-id="4080"]')), {
    x: handleClaim.x + 30,
    y: handleClaim.y + 10,
  });
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(undo('Move/Resize')).toBeVisible();
  await settled();

  await exportPassesTheChecker(request, modelId);

  // Every step undone in turn, back to the view as imported.
  for (const label of [
    'Move/Resize',
    'Connection Router',
    'Create Connection',
    'Invert Connection Direction',
    'Change Target Connection',
    'Create Bendpoint',
    'Create Connection',
  ]) {
    await undo(label).click();
    await settled();
  }
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

test('two sessions bend the same connection: the later bend meets the conflict, and the view is read again', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await secondSession(browser, baseURL);
  try {
    // Customer Information Service serves Insurant: a straight connection, up.
    const serving = (session: Page) =>
      session.locator('[data-view="4056"] > svg').locator('[data-id="4160"]');
    const handle = (session: Page, kind: 'create' | 'move') =>
      session.locator('[data-view="4056"] > svg').locator(`[data-bendpoint="${kind}"]`);
    for (const session of [page, other]) {
      await openModel(session, modelId);
      await treeRow(session, 'Layered View', 3).dblclick();
      await expect(figureIn(session, 'Client')).toBeVisible();
      const middle = await middleOf(serving(session));
      await session.mouse.click(middle.x, middle.y);
      await expect(handle(session, 'create')).toHaveCount(1);
    }

    // The first session bends it; the second still shows it straight.
    const first = await middleOf(handle(page, 'create').first());
    await drag(page, first, { x: first.x + 40, y: first.y });
    await expect(page.getByRole('button', { name: 'Undo Create Bendpoint' })).toBeVisible();
    await expect(handle(other, 'move')).toHaveCount(0);

    // The second session's bend meets the change: the notice, and the view read again with the
    // first session's bendpoint.
    const second = await middleOf(handle(other, 'create').first());
    await drag(other, second, { x: second.x - 40, y: second.y });
    await expect(other.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Create Bendpoint was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    await expect(handle(other, 'move')).toHaveCount(1);
    await expect(other.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // On the version read again, the second session moves the bendpoint.
    const bendpoint = await middleOf(handle(other, 'move').first());
    await drag(other, bendpoint, { x: bendpoint.x + 30, y: bendpoint.y });
    await expect(other.getByRole('button', { name: 'Undo Move Bendpoint' })).toBeEnabled();
  } finally {
    await other.context().close();
  }
});

test('two sessions turn the same connection round: the later inversion meets the conflict instead of turning it back', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const other = await secondSession(browser, baseURL);
  const settled = quietOf(other);
  /** The names of the ends of Accept's trigger of Valuate, source first. */
  const ends = async () => {
    const response = await request.get(`/api/models/${modelId}/concepts/659`);
    const concept = (await response.json()) as {
      source?: { name: string };
      target?: { name: string };
    };
    return [concept.source?.name, concept.target?.name];
  };
  const invert = async (session: Page) => {
    const middle = await middleOf(
      session.locator('[data-view="4056"] > svg').locator('[data-id="4142"]'),
    );
    await session.mouse.click(middle.x, middle.y, { button: 'right' });
    await session
      .getByRole('menu', { name: 'View menu' })
      .getByRole('menuitem', { name: 'Invert Connection Direction' })
      .click();
  };
  try {
    // Both sessions show Accept triggering Valuate; neither has selected the connection yet.
    for (const session of [page, other]) {
      await openModel(session, modelId);
      await treeRow(session, 'Layered View', 3).dblclick();
      await expect(figureIn(session, 'Accept')).toBeVisible();
    }

    // The first session turns it round.
    await invert(page);
    await expect(
      page.getByRole('button', { name: 'Undo Invert Connection Direction' }),
    ).toBeVisible();
    await expect.poll(ends).toEqual(['Valuate', 'Accept']);

    // The second session selects it only now, in its view that still shows it the other way: its
    // inversion meets the change instead of turning the relationship back.
    await invert(other);
    await expect(other.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Invert Connection Direction was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    expect(await ends()).toEqual(['Valuate', 'Accept']);
    // Read again, its view shows the new direction, which it may turn round.
    await settled();
    await invert(other);
    await expect(
      other.getByRole('button', { name: 'Undo Invert Connection Direction' }),
    ).toBeVisible();
    await expect.poll(ends).toEqual(['Accept', 'Valuate']);
  } finally {
    await other.context().close();
  }
});

test('two sessions format the same object: the later format meets the conflict, and the view is read again', async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await secondSession(browser, baseURL);
  try {
    for (const session of [page, other]) {
      await openModel(session, modelId);
      await treeRow(session, 'Layered View', 3).dblclick();
      await figureIn(session, 'Client').click();
      await propertiesTab(session, 'Appearance').click();
    }
    // The first session gives Client another fill colour; the second still shows the old one.
    await page.getByLabel('Choose Fill Colour').fill('#123456');
    await expect(page.getByRole('button', { name: 'Undo Change Fill Colour' })).toBeVisible();

    // The second session's line width meets the change of the same object: the notice, the view
    // read again with the first session's colour, and nothing to undo.
    const width = other.getByRole('combobox', { name: 'Line Width' });
    await width.selectOption('3');
    await expect(other.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Line Width was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    await expect(
      other.locator('[data-view="4056"] > svg').locator('[fill="#123456"]').first(),
    ).toBeAttached();
    await expect(other.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // On the version read again, the second session's line width goes through.
    await width.selectOption('3');
    await expect(other.getByRole('button', { name: 'Undo Line Width' })).toBeEnabled();
  } finally {
    await other.context().close();
  }
});

/** How many names of the copy hold the text, case sensitive, without folders and relations. */
async function matching(request: APIRequestContext, text: string): Promise<number> {
  const query = new URLSearchParams({ text, matchCase: 'true', from: '' });
  const response = await request.get(`/api/models/${modelId}/find?${query.toString()}`);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { total: number }).total;
}

test('two sessions on a Replace All: a rename meanwhile makes the whole Replace All conflict, and it changes nothing', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const other = await secondSession(browser, baseURL);
  try {
    await selectClientIn(page);
    await selectClientIn(other);
    const customers = await matching(request, 'Customer');
    expect(customers).toBeGreaterThan(1);

    // The first session's Replace All reads the matches, and then their versions with the names
    // that it renames from; before its edit reaches the app-api, the second session renames one of
    // the matches.
    let edits = 0;
    const operations = (url: URL) => url.pathname.endsWith('/operations');
    await page.route(operations, async (route) => {
      edits += 1;
      if (edits === 1) {
        await treeRow(other, 'Customer', 4).click();
        await other.keyboard.press('F2');
        const field = other.getByRole('textbox', { name: 'New name' });
        await field.fill('Customer Desk');
        await field.press('Enter');
        await expect(treeRow(other, 'Customer Desk', 4)).toBeVisible();
      }
      await route.continue();
    });
    await page.keyboard.press('Control+f');
    const dialog = page.getByRole('dialog', { name: 'Find/Replace' });
    await dialog.getByRole('combobox', { name: 'Find:' }).fill('Customer');
    await dialog.getByRole('combobox', { name: 'Replace With:' }).fill('Patron');
    await dialog.getByRole('checkbox', { name: 'Case Sensitive' }).check();
    await dialog.getByRole('button', { name: 'Replace All' }).click();

    // The renamed match has a version newer than the one that the edit expects: the whole
    // Replace All meets the conflict as one edit, and none of its renames is made.
    await expect(page.getByRole('region', { name: 'Messages' }).getByRole('alert')).toContainText(
      'Rename was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    expect(await matching(request, 'Patron')).toBe(0);
    expect(await matching(request, 'Customer Desk')).toBe(1);
    expect(await matching(request, 'Customer')).toBe(customers);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    // Once more, on what it reads now, the Replace All goes through, the second session's name
    // included.
    await page.unroute(operations);
    await dialog.getByRole('button', { name: 'Replace All' }).click();
    await expect(page.getByRole('button', { name: 'Undo Rename' })).toBeEnabled();
    await expect.poll(() => matching(request, 'Customer')).toBe(0);
    expect(await matching(request, 'Patron Desk')).toBe(1);
    expect(await matching(request, 'Patron')).toBe(customers);
    await exportPassesTheChecker(request, modelId);
  } finally {
    await other.context().close();
  }
});

/** The specializations of the copy, by their names. */
async function profileNames(request: APIRequestContext): Promise<string[]> {
  const response = await request.get(`/api/models/${modelId}/profiles`);
  const { items } = (await response.json()) as { items: { name: string }[] };
  return items.map((item) => item.name);
}

async function openSpecializations(page: Page) {
  await openModel(page, modelId);
  await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Specializations Manager' }).click();
  return page.getByRole('dialog', { name: 'Specializations Manager' });
}

test('two sessions change the same specialization: the later Change Specializations meets the conflict as a whole', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  const created = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: {
      operation: {
        type: 'createProfile',
        id: 'id-acceptance-customer',
        name: 'Customer',
        conceptType: 'BusinessActor',
      },
    },
  });
  expect(created.status()).toBe(200);
  const other = await secondSession(browser, baseURL);
  try {
    // Both sessions open the manager on the same specialization; the first renames it and adds
    // one, but waits.
    const manager = await openSpecializations(page);
    const otherManager = await openSpecializations(other);
    await manager.getByRole('textbox', { name: 'Name of Customer' }).fill('Client');
    await manager.getByRole('button', { name: 'New' }).click();

    // The second session renames it and applies its change.
    const otherName = otherManager.getByRole('textbox', { name: 'Name of Customer' });
    await otherName.fill('Buyer');
    await otherName.press('Enter');
    await otherManager.getByRole('button', { name: 'OK' }).click();
    await expect(other.getByRole('button', { name: 'Undo Change Specializations' })).toBeEnabled();

    // The first session's OK meets the change: nothing of it is done, not even the new one.
    await manager.getByRole('button', { name: 'OK' }).click();
    const notice = page.getByRole('region', { name: 'Messages' }).getByRole('alert');
    await expect(notice).toContainText(
      'Change Specializations was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.',
    );
    expect(await profileNames(request)).toEqual(['Buyer']);

    // Opened again, the manager shows the change of the second session, and the rename goes through.
    await treeRow(page, 'Archisurance', 1).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Specializations Manager' }).click();
    const again = page.getByRole('textbox', { name: 'Name of Buyer' });
    await again.fill('Client');
    await again.press('Enter');
    await manager.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('button', { name: 'Undo Change Specializations' })).toBeEnabled();
    expect(await profileNames(request)).toEqual(['Client']);
    await exportPassesTheChecker(request, modelId);
  } finally {
    await other.context().close();
  }
});
