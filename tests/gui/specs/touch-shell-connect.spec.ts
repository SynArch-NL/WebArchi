// The touch shell's connections (#172, touch-shell-plan §2.4), in the projects of a phone, a tablet,
// and a PC with touch, on copies of Archisurance with a view of Client, Insurant, and Customer File:
// `⊕` dragged onto another element asks for the relationship and then whether to reference the one
// that exists; `⊕` dragged onto an empty spot or tapped opens the picker of the targets that the
// rules allow, which adds a new
// element with its relationship; a bendpoint is added and moved by its handles and deleted from
// the menu;
// `⊕` dragged onto a connection connects to it with a relationship that the rules allow there; and
// the picker adds a relationship of the model with its end.
// After every flow the export passes Archi's checker.

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  exportPassesTheChecker,
  figure,
  importArchisurance,
  MUTATION_HEADERS,
} from '../support.ts';
import { doubleTap, drag, rulesReadByTouch, tap, type ScreenPoint } from '../touch.ts';

const VIEW = 'id-touch-connect-view';
/** Client, Insurant, the assignment between them, and Customer File, in Archisurance. */
const CLIENT = '1337';
const INSURANT = '1368';
const ASSIGNMENT = '1381';
const CUSTOMER_FILE = '674';
/** Register's access to Customer File, "create/ update". */
const ACCESS = '693';

let modelId = '';

async function operation(request: APIRequestContext, body: unknown) {
  const answer = await request.post(`/api/models/${modelId}/operations`, {
    headers: MUTATION_HEADERS,
    data: { operation: body },
  });
  expect(answer.status()).toBe(200);
}

/** A new view with the objects of Client, Insurant, and Customer File, and no connection yet. */
async function createView(request: APIRequestContext, withAssignment: boolean) {
  const tree = await request.get(`/api/models/${modelId}/tree`);
  const views = (
    (await tree.json()) as { items: { id: string; folderType?: string }[] }
  ).items.find((item) => item.folderType === 'diagrams');
  await operation(request, {
    type: 'createView',
    folder: views?.id,
    viewType: 'ArchimateDiagramModel',
    id: VIEW,
    name: 'Touch view',
  });
  const object = (id: string, element: string, x: number, y: number) => ({
    container: { kind: 'view', id: VIEW },
    object: {
      eClass: 'DiagramModelArchimateObject',
      id,
      archimateElement: element,
      bounds: { x, y, width: 120, height: 55 },
    },
  });
  await operation(request, {
    type: 'addComponents',
    components: [
      object('o-client', CLIENT, 40, 40),
      object('o-insurant', INSURANT, 260, 40),
      object('o-file', CUSTOMER_FILE, 40, 220),
    ],
  });
  if (withAssignment) {
    await operation(request, {
      type: 'addComponents',
      components: [
        {
          container: { kind: 'component', id: 'o-client' },
          object: {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c-assign',
            archimateRelationship: ASSIGNMENT,
            source: 'o-client',
            target: 'o-insurant',
          },
        },
      ],
    });
  }
}

interface StoredConnection {
  readonly id: string;
  readonly target: string;
  readonly archimateRelationship?: string;
  readonly bendpoints?: readonly unknown[];
}

/** The connections of the view as stored. */
async function connectionsOf(request: APIRequestContext): Promise<StoredConnection[]> {
  const answer = await request.get(`/api/models/${modelId}/views/${VIEW}`);
  const { view } = (await answer.json()) as { view: { children?: unknown[] } };
  const found: StoredConnection[] = [];
  const walk = (nodes: readonly unknown[] | undefined) => {
    for (const node of nodes ?? []) {
      const each = node as { children?: unknown[]; sourceConnections?: StoredConnection[] };
      found.push(...(each.sourceConnections ?? []));
      walk(each.children);
    }
  };
  walk(view.children);
  return found;
}

/** The middle of the assignment's line, between Client's right edge and Insurant's left. */
async function assignmentLine(page: Page): Promise<ScreenPoint> {
  const client = await boxOf(figure(page, VIEW, 'Client'));
  const insurant = await boxOf(figure(page, VIEW, 'Insurant'));
  return {
    x: (client.x + client.width + insurant.x) / 2,
    y: client.y + client.height / 2,
  };
}

async function middleOf(page: Page, text: string): Promise<ScreenPoint> {
  const box = await boxOf(figure(page, VIEW, text));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The middle of the connect handle (`⊕`) of the selection. */
async function plusOf(page: Page): Promise<ScreenPoint> {
  const handle = page.locator(`[data-view="${VIEW}"] [data-connect-handle]`);
  await expect(handle).toBeVisible();
  const box = await boxOf(handle);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function openView(page: Page) {
  // The browser remembers the touch shell, as after a switch.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW}`);
  await expect(figure(page, VIEW, 'Customer File')).toBeVisible();
  // Of Customer File, which no flow selects first.
  await rulesReadByTouch(page, await middleOf(page, 'Customer File'));
}

test.afterEach(async ({ request }) => {
  if (modelId === '') {
    return;
  }
  await exportPassesTheChecker(request, modelId);
  await deleteModel(request, modelId);
  modelId = '';
});

test('connects two elements by ⊕, reusing their relationship, and adds a connected element', async ({
  page,
  request,
}) => {
  modelId = await importArchisurance(request);
  await createView(request, false);
  await openView(page);

  // `⊕` dragged onto Insurant asks for the relationship, and then, as Client is assigned to
  // Insurant already, whether to reference that assignment.
  await tap(page, await middleOf(page, 'Client'));
  await drag(page, await plusOf(page), await middleOf(page, 'Insurant'));
  const choice = page.getByRole('dialog', { name: 'Connect Client to Insurant' });
  await choice
    .getByRole('list', { name: 'From Client to Insurant' })
    .getByRole('button', { name: 'Assigned to', exact: true })
    .tap();
  const existing = page.getByRole('dialog', { name: 'New Connection' });
  await existing.getByRole('button', { name: 'Reference Assignment relation' }).tap();
  await expect
    .poll(async () => (await connectionsOf(request)).map((each) => each.archimateRelationship))
    .toEqual([ASSIGNMENT]);
  // The new connection is selected once the read that holds it is shown, which may follow the
  // stored connection; a tap before it would lose the selection to it.
  await expect(page.getByRole('toolbar', { name: 'Actions of Assignment relation' })).toBeVisible();

  // `⊕` dragged onto an empty spot opens the picker of its targets there.
  await tap(page, await middleOf(page, 'Client'));
  const file = await boxOf(figure(page, VIEW, 'Customer File'));
  await drag(page, await plusOf(page), { x: file.x + file.width + 100, y: file.y + 20 });
  const picker = page.getByRole('dialog', { name: 'Connect from Client' });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: 'Close' }).tap();
  await expect(picker).toBeHidden();

  // `⊕` tapped opens the same picker; a new role named there comes with its relationship, which
  // the user chooses.
  await tap(page, await middleOf(page, 'Client'));
  await tap(page, await plusOf(page));
  await picker.getByRole('searchbox').fill('Agent');
  await picker.getByRole('button', { name: 'Show all types' }).tap();
  await picker.getByRole('button', { name: '"Agent" as Business Role', exact: true }).tap();
  await page
    .getByRole('dialog', { name: 'Connect Client to Agent' })
    .getByRole('button', { name: 'Assigned to', exact: true })
    .tap();
  await expect(figure(page, VIEW, 'Agent')).toBeVisible();
  await expect.poll(async () => (await connectionsOf(request)).length).toBe(2);
});

test('bends a connection, and connects an element to it by ⊕', async ({ page, request }) => {
  modelId = await importArchisurance(request);
  await createView(request, true);
  await openView(page);

  // A tap selects the assignment; its handle in the middle adds a bendpoint.
  const line = await assignmentLine(page);
  await tap(page, line);
  const actions = page.getByRole('toolbar', { name: 'Actions of Assignment relation' });
  await expect(actions).toBeVisible();
  await drag(page, line, { x: line.x, y: line.y + 70 });
  const bends = async () =>
    (await connectionsOf(request)).find((each) => each.id === 'c-assign')?.bendpoints?.length ?? 0;
  await expect.poll(bends).toBe(1);
  // The bendpoint's own handle moves it.
  const stored = async () =>
    JSON.stringify(
      (await connectionsOf(request)).find((each) => each.id === 'c-assign')?.bendpoints,
    );
  const before = await stored();
  await drag(page, { x: line.x, y: line.y + 70 }, { x: line.x + 50, y: line.y + 90 });
  await expect.poll(stored).not.toBe(before);
  expect(await bends()).toBe(1);

  // Delete Bendpoints in the connection's menu straightens it again.
  await actions.getByRole('button', { name: 'More actions' }).tap();
  await page.getByRole('menuitem', { name: 'Delete Bendpoints', exact: true }).tap();
  await expect.poll(bends).toBe(0);

  // Customer File may only be associated with the assignment, both ways round: the question
  // offers the association forward and in reverse.
  await tap(page, await middleOf(page, 'Customer File'));
  await drag(page, await plusOf(page), await assignmentLine(page));
  await page
    .getByRole('list', { name: 'From Customer File to Assignment relation' })
    .getByRole('button', { name: 'Associated to', exact: true })
    .tap();
  await expect
    .poll(async () => (await connectionsOf(request)).some((each) => each.target === 'c-assign'))
    .toBe(true);
  await expect(
    page.getByRole('toolbar', { name: 'Actions of Association relation' }),
  ).toBeVisible();

  // The picker's `Relations` adds a relationship of the model, which brings its end that the
  // view does not show: Register's access to Customer File.
  const file = await boxOf(figure(page, VIEW, 'Customer File'));
  // The new association is selected, and its action bar floats beside Customer File: a tap well
  // below takes the selection away first.
  await tap(page, { x: file.x + file.width + 120, y: file.y + file.height + 240 });
  await expect(page.getByRole('toolbar', { name: 'Actions of Association relation' })).toBeHidden();
  await doubleTap(page, { x: file.x + file.width + 120, y: file.y + file.height / 2 });
  const picker = page.getByRole('dialog', { name: 'Add to View' });
  await picker.getByRole('button', { name: /Layers/ }).tap();
  await page.getByRole('option', { name: 'Relations', exact: true }).tap();
  await picker.getByRole('searchbox').fill('create');
  await picker
    .getByRole('button', { name: 'create/ update (Register - Customer File), Access relation' })
    .tap();
  await expect(figure(page, VIEW, 'Register')).toBeVisible();
  await expect
    .poll(async () => (await connectionsOf(request)).map((each) => each.archimateRelationship))
    .toContain(ACCESS);
});
