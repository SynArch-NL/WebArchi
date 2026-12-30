// ARM in a view (iteration 12): a nesting into an element's object offers new relationships from
// the parent to the child, as the model's ARM settings say, in the same edit as the nesting: after
// a move, a new element of the palette, and a drop of several elements from the model tree; and
// the settings in the model's properties; and a drag out of an element shows the relationship that the
// nesting stood for (#604). And the question of a view that is behind another tab: the user learns of it,
// and answers it once the view shows (#573); and the Magic Connector's menu, which comes before or after
// ARM's question and not with it (#619). On a copy of Archisurance that each test imports and
// deletes again, never on the demo model.

import { expect, test } from '../test.ts';

import {
  boxOf,
  deleteModel,
  dragTo,
  exportPassesTheChecker,
  figure,
  fromHandleClaim,
  HANDLE_CLAIM,
  importArchisurance,
  insideHandleClaim,
  middleOf,
  openFolders,
  openModel,
  readsAfterEdits,
  rulesRead,
  treeRow,
  viewCanvas,
} from '../support.ts';

const LAYERED = '4056';

let modelId = '';

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Handle Claim')).toBeVisible();
  await rulesRead(page, LAYERED, 'Client');
});

test.afterEach(async ({ request }) => {
  await deleteModel(request, modelId);
});

test('offers a relationship when an element moves into another, and none once the settings stop it', async ({
  page,
  request,
}) => {
  // Its label runs over three lines: the figure by its ID.
  const service = viewCanvas(page, LAYERED).locator('[data-id="4080"]');
  await dragTo(page, service, await insideHandleClaim(page, LAYERED));
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(dialog).toContainText(
    "Select a relationship type if you wish to create a new relationship between 'Handle Claim' and 'Customer Information Service'.",
  );
  await expect(
    dialog.getByRole('option', {
      name: 'Realization relation: Handle Claim realizes Customer Information Service',
    }),
  ).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'OK' }).click();
  // One edit: the move with the new relationship and its connection.
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await expect
    .poll(() => fromHandleClaim(request, modelId, '1214'))
    .toEqual(['RealizationRelationship']);
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect.poll(() => fromHandleClaim(request, modelId, '1214')).toEqual([]);

  // The model's ARM settings: no offer when moving.
  await treeRow(page, 'Archisurance', 1).click();
  const properties = page.getByRole('tabpanel', { name: 'Properties' });
  await properties.getByRole('tab', { name: 'ARM' }).click();
  const offerOnMove = properties.getByRole('checkbox', {
    name: 'Offer to create new relation when moving an element to a new parent element',
  });
  await offerOnMove.click();
  await expect(page.getByRole('button', { name: 'Undo ARM Settings' })).toBeVisible();
  // The box shows the settings of the model as read, as the view editor uses them: once the model
  // is read again after the change, the move no longer offers a relationship.
  await expect(offerOnMove).not.toBeChecked();
  await dragTo(page, service, await insideHandleClaim(page, LAYERED));
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(await fromHandleClaim(request, modelId, '1214')).toEqual([]);
  await exportPassesTheChecker(request, modelId);
});

test('offers a relationship for a new element of the palette in an element, in its Create Element', async ({
  page,
  request,
}) => {
  const before = (await fromHandleClaim(request, modelId, HANDLE_CLAIM)).length;
  await page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Business Service', exact: true })
    .click();
  const inside = await insideHandleClaim(page, LAYERED);
  await page.mouse.click(inside.x, inside.y);
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(
    dialog.getByRole('option', {
      name: 'Realization relation: Handle Claim realizes Business Service',
    }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'OK' }).click();
  // The new element's name is edited at once, after the dialog, as Archi does.
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeFocused();
  await editor.press('Enter');
  await expect(page.getByRole('button', { name: 'Undo Create Element' })).toBeVisible();
  await expect
    .poll(async () => (await fromHandleClaim(request, modelId, HANDLE_CLAIM)).length)
    .toBe(before + 1);
  await page.getByRole('button', { name: 'Undo Create Element' }).click();
  await expect
    .poll(async () => (await fromHandleClaim(request, modelId, HANDLE_CLAIM)).length)
    .toBe(before);
  await exportPassesTheChecker(request, modelId);
});

test('offers a relationship for each element dropped from the tree into an element, and copies a choice made with Ctrl', async ({
  page,
  request,
}) => {
  await openFolders(page, ['Business', 2], ['Information', 3]);
  await treeRow(page, 'Customer File', 4).click();
  await treeRow(page, 'Insurance Policy', 4).click({ modifiers: ['Control'] });
  const canvas = await boxOf(viewCanvas(page, LAYERED));
  const inside = await insideHandleClaim(page, LAYERED);
  await treeRow(page, 'Insurance Policy', 4).dragTo(viewCanvas(page, LAYERED), {
    targetPosition: { x: inside.x - canvas.x, y: inside.y - canvas.y },
  });
  const dialog = page.getByRole('dialog', { name: 'New Relationships' });
  const ofFile = dialog.getByRole('combobox', { name: 'Relationship of Customer File' });
  const ofPolicy = dialog.getByRole('combobox', { name: 'Relationship of Insurance Policy' });
  await expect(ofFile.locator('option:checked')).toHaveText(
    'Access relation: Handle Claim accesses Customer File',
  );
  // (none) with Ctrl held goes to every row; then Access again for the policy alone.
  await page.keyboard.down('Control');
  await ofFile.selectOption({ label: '(none)' });
  await page.keyboard.up('Control');
  await expect(ofPolicy.locator('option:checked')).toHaveText('(none)');
  await ofPolicy.selectOption({ label: 'Access relation: Handle Claim accesses Insurance Policy' });
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: 'Undo Add Elements' })).toBeVisible();
  await expect.poll(() => fromHandleClaim(request, modelId, '675')).toEqual(['AccessRelationship']);
  expect(await fromHandleClaim(request, modelId, '674')).toEqual([]);
  await exportPassesTheChecker(request, modelId);
});

test('tells of a question of a view behind another tab, which opens there and lets go on what waits for it', async ({
  page,
  request,
}) => {
  const OTHER = '4165';
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  const messages = page.getByRole('region', { name: 'Messages' });
  await treeRow(page, 'Actor Cooperation view', 3).dblclick();
  await expect(figure(page, OTHER, 'Customer')).toBeVisible();
  await tab('Layered View').click();
  await expect(figure(page, LAYERED, 'Handle Claim')).toBeVisible();

  // The nesting reads the relationships before it asks, and the user goes to the other view meanwhile.
  const { promise: read, resolve: letRead } = Promise.withResolvers<undefined>();
  let reads = 0;
  await page.route(/\/concepts\/[^/]+\/relations/, async (route) => {
    reads += 1;
    await read;
    await route.continue();
  });
  await dragTo(
    page,
    viewCanvas(page, LAYERED).locator('[data-id="4080"]'),
    await insideHandleClaim(page, LAYERED),
  );
  await expect.poll(() => reads).toBeGreaterThan(0);
  await tab('Actor Cooperation view').click();
  await expect(figure(page, OTHER, 'Customer')).toBeVisible();
  letRead(undefined);
  await expect(messages.getByRole('alert')).toContainText(
    "The view 'Layered View' asks a question. The later changes in that view wait until you answer it.",
  );
  await expect(tab('Layered View (asks a question)')).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // What the user makes in the view in front shows while the question waits: a note, whose text is
  // edited once the view has read it. An Undo of it goes at once.
  const canvas = viewCanvas(page, OTHER);
  const drawn = await canvas.locator('[data-id]').count();
  const area = await boxOf(canvas);
  await page
    .getByRole('complementary', { name: 'Palette' })
    .getByRole('button', { name: 'Note' })
    .click();
  await page.mouse.click(area.x + area.width - 200, area.y + area.height - 100);
  const editor = page.getByRole('textbox', { name: 'Label' });
  await expect(editor).toBeFocused();
  await editor.press('Escape');
  await expect(canvas.locator('[data-id]')).toHaveCount(drawn + 1);
  await page.keyboard.press('Control+z');
  await expect(canvas.locator('[data-id]')).toHaveCount(drawn);
  await expect(messages.getByRole('alert')).toHaveCount(1);

  // A drag there is stored too.
  const customer = figure(page, OTHER, 'Customer');
  const at = await middleOf(customer);
  const drawnAt = await customer.getAttribute('transform');
  const answer = page.waitForResponse(
    (response) => response.url().endsWith('/operations') && response.request().method() === 'POST',
  );
  await dragTo(page, customer, { x: at.x + 40, y: at.y + 24 });
  expect((await answer).ok()).toBe(true);
  await expect(customer).not.toHaveAttribute('transform', drawnAt ?? '');
  await expect(messages.getByRole('alert')).toHaveCount(1);

  // The question opens as the view shows, as a modal dialog with the focus in it.
  await messages.getByRole('button', { name: "Show the View 'Layered View'" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'OK' })).toBeFocused();
  expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
  await expect(tab('Layered View')).toBeVisible();
  await expect(messages.getByRole('alert').filter({ hasText: 'asks a question' })).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);

  // The nesting is made with its relationship, and is the last edit: an Undo undoes it, and not the drag.
  await expect
    .poll(() => fromHandleClaim(request, modelId, '1214'))
    .toEqual(['RealizationRelationship']);
  await page.getByRole('button', { name: 'Undo Move/Resize' }).click();
  await expect.poll(() => fromHandleClaim(request, modelId, '1214')).toEqual([]);
  await page.getByRole('button', { name: 'Redo Move/Resize' }).click();
  await expect
    .poll(() => fromHandleClaim(request, modelId, '1214'))
    .toEqual(['RealizationRelationship']);
  await exportPassesTheChecker(request, modelId);
});

for (const first of ['question', 'menu'] as const) {
  test(`asks one question at a time: ${
    first === 'question'
      ? "the Magic Connector's menu comes once ARM's question is answered"
      : "ARM's question comes once a choice is made in the Magic Connector's menu"
  }`, async ({ page, request }) => {
    const dialog = page.getByRole('dialog', { name: 'New Relationship' });
    const menu = page.getByRole('menu', { name: 'Magic Connector' });

    // Both gestures read relationships before they ask; the test lets the reads of each go on.
    const reads = {
      question: Promise.withResolvers<undefined>(),
      menu: Promise.withResolvers<undefined>(),
    };
    const asked = new Set<string>();
    await page.route(/\/concepts\/[^/]+\/relations/, async (route) => {
      const [, concept = ''] = /\/concepts\/([^/]+)\//.exec(route.request().url()) ?? [];
      const of = [HANDLE_CLAIM, '1214'].includes(concept) ? 'question' : 'menu';
      asked.add(of);
      await reads[of].promise;
      await route.continue();
    });
    await dragTo(
      page,
      viewCanvas(page, LAYERED).locator('[data-id="4080"]'),
      await insideHandleClaim(page, LAYERED),
    );
    const client = await middleOf(figure(page, LAYERED, 'Client'));
    const insurer = await middleOf(figure(page, LAYERED, 'Insurer'));
    await page
      .getByRole('complementary', { name: 'Palette' })
      .getByRole('button', { name: 'Magic Connector', exact: true })
      .click();
    await page.mouse.click(client.x, client.y);
    await page.mouse.click(insurer.x, insurer.y);
    await expect.poll(() => asked.size).toBe(2);

    const [now, waits] = first === 'question' ? [dialog, menu] : [menu, dialog];
    reads[first].resolve(undefined);
    await expect(now).toBeVisible();
    const read = page.waitForResponse(/\/concepts\/[^/]+\/relations/);
    reads[first === 'question' ? 'menu' : 'question'].resolve(undefined);
    await read;
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    await expect(now).toBeVisible();
    await expect(waits).toHaveCount(0);

    // Each is answered with the pointer, whose press outside a menu would close it.
    const answerQuestion = async () => {
      expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
      await expect(dialog.getByRole('button', { name: 'OK' })).toBeFocused();
      await dialog.getByRole('button', { name: 'OK' }).click();
    };
    const chooseInMenu = async () => {
      await expect(menu.getByRole('menuitem').first()).toBeFocused();
      await menu.getByRole('menuitem', { name: 'Assigned to' }).click();
    };
    if (first === 'question') {
      await answerQuestion();
      await chooseInMenu();
    } else {
      await chooseInMenu();
      await answerQuestion();
    }
    await expect(dialog).toHaveCount(0);
    await expect(menu).toHaveCount(0);

    // Both are made: the nesting with its relationship, and the connection after it.
    await expect(page.getByRole('button', { name: 'Undo Create Connection' })).toBeVisible();
    await expect
      .poll(() => fromHandleClaim(request, modelId, '1214'))
      .toEqual(['RealizationRelationship']);
    await page.getByRole('button', { name: 'Undo Create Connection' }).click();
    await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
    await exportPassesTheChecker(request, modelId);
  });
}

test('shows the relationship of an element that is dragged out of another one, once, however it was nested', async ({
  page,
  request,
}) => {
  // Archi's demo model nests Customer Data Access in Home & Away Policy Administration, with a
  // composition between the two and no connection of it in the view (#604).
  const STRUCTURE = '3944';
  const [PARENT, CHILD] = ['3956', '3959'];
  await treeRow(page, 'Application Structure View', 3).dblclick();
  const canvas = viewCanvas(page, STRUCTURE);
  const readsDone = readsAfterEdits(page);
  const child = canvas.locator(`[data-id="${CHILD}"]`);
  await expect(child).toBeVisible();
  const connections = canvas.locator(':scope > g > g:nth-child(2) > g');
  await expect(connections).toHaveCount(3);
  const inside = await middleOf(child);
  const parent = await boxOf(canvas.locator(`[data-id="${PARENT}"]`));
  const outside = { x: inside.x, y: parent.y + parent.height + 60 };
  const moved = page.getByRole('button', { name: 'Undo Move/Resize' });

  // Out: the composition shows. One Undo takes it back with the move.
  await dragTo(page, child, outside);
  await expect(connections).toHaveCount(4);
  await moved.click();
  await expect(connections).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Redo Move/Resize' })).toBeVisible();

  // Out, in, and out again without a pause (#603): it shows once.
  for (const to of [outside, inside, outside]) {
    await dragTo(page, child, to);
  }
  await expect(connections).toHaveCount(4);
  await readsDone();
  await expect(connections).toHaveCount(4);
  await exportPassesTheChecker(request, modelId);
});
