// What the GUI tests share: opening the demo model's workbench, finding the rows of its tree, and
// a copy of Archisurance for the tests that edit, which never edit the demo model.

import { readFileSync } from 'node:fs';

import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { loadArchimateFile } from '@webarchi/archimate-io';

import { MUTATION_HEADERS } from './auth.ts';

export { MUTATION_HEADERS } from './auth.ts';

export const DEMO_MODEL = 'demo-archisurance';

/**
 * Gives every call of the page, or those given, a proxy's 503 in place of the app-api's answer, as
 * during an update of the installation (#580). Returns the way to have the app-api answer again.
 */
export async function stopAnswering(
  page: Page,
  calls: string | RegExp = '**/api/**',
): Promise<() => Promise<void>> {
  await page.route(calls, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'text/html',
      body: '<h1>503 Service Unavailable</h1>',
    }),
  );
  return () => page.unroute(calls);
}

/** Holds the reads of the model's top-level folders back until the answer is called (#598). */
export async function holdFolders(page: Page): Promise<() => void> {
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

/**
 * Returns to the page's window more than a minute later, which reads the session again, and what
 * the screens show: the clock is moved, and its timers run on.
 */
export async function returnAfterAMinute(page: Page): Promise<void> {
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 61_000);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
}

/** The note of a panel whose content could not be read again, and stays (#596). */
export const notReadAgain = (within: Page | Locator): Locator =>
  within
    .getByRole('alert')
    .filter({ hasText: 'This may be out of date. It could not be read again:' });

/** A row of the model tree, by its text and, where names repeat, its level. */
export function treeRow(page: Page, text: string, level?: number): Locator {
  const levelPart = level === undefined ? '' : `[aria-level="${String(level)}"]`;
  return page.locator(`[role="treeitem"]${levelPart}[aria-label="${text}"]`).first();
}

/** A tab of the properties panel (the dock has tabs with the same names). */
export function propertiesTab(page: Page, name: string): Locator {
  return page
    .locator('[role="tablist"][aria-orientation="vertical"]')
    .getByRole('tab', { name, exact: true });
}

/** The box of an element on the page, as `Locator.boundingBox` answers it when the element is shown. */
export type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

/**
 * The box of an element, measured again until there is one. After an edit the view is read again
 * and its nodes are replaced, so a node that Playwright found a moment ago can be detached when it
 * is measured, and `boundingBox()` then answers `null`: the flows of connections and resizing failed
 * so in CI on 2026-11-05, with the node found as visible just before.
 */
export async function boxOf(locator: Locator): Promise<Box> {
  // First as long as Playwright waits for an element to be shown (the test's timeout), as a plain
  // boundingBox() waited for it to be attached; then the redraw, within the expect timeout.
  await locator.waitFor({ state: 'visible' });
  const found: { box?: Box } = {};
  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        if (box !== null) {
          found.box = box;
        }
        return box !== null;
      },
      { message: `${locator.toString()} has no box` },
    )
    .toBe(true);
  if (found.box === undefined) {
    throw new Error(`${locator.toString()} has no box`);
  }
  return found.box;
}

/** The middle of an element on the page, measured with `boxOf`. */
export async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await boxOf(locator);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The group that an open view draws in, which pans and zooms. */
export function viewRoot(page: Page, viewId: string): Locator {
  return viewCanvas(page, viewId).locator('xpath=./*[local-name()="g"]');
}

export async function openWorkbench(page: Page): Promise<void> {
  await page.goto(`/#/models/${DEMO_MODEL}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  // The model opens with its Views folder open, as in Archi.
  await expect(treeRow(page, 'Views', 2)).toHaveAttribute('aria-expanded', 'true');
}

/** Opens the folders of a path in the tree with a double click each. */
export async function openFolders(page: Page, ...path: readonly (readonly [string, number])[]) {
  for (const [text, level] of path) {
    const row = treeRow(page, text, level);
    if ((await row.getAttribute('aria-expanded')) !== 'true') {
      await row.dblclick();
    }
    await expect(row).toHaveAttribute('aria-expanded', 'true');
  }
}

/**
 * Closes open folders. The tree is virtualised: a long open folder pushes the rows below it out of
 * the rendered rows, so a test closes it before it looks for a row further down.
 */
export async function closeFolders(page: Page, ...path: readonly (readonly [string, number])[]) {
  for (const [text, level] of path) {
    const row = treeRow(page, text, level);
    if ((await row.getAttribute('aria-expanded')) === 'true') {
      await row.dblclick();
    }
    await expect(row).toHaveAttribute('aria-expanded', 'false');
  }
}

/** Selects Client, a business actor of the demo model, in the tree. */
export async function selectClient(page: Page): Promise<void> {
  await openFolders(page, ['Business', 2], ['Actors', 3]);
  await treeRow(page, 'Client', 4).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
}

/**
 * The two rules of the style's controls that both shells hold (#305), on an object with Archi's
 * default opacity: the opacity takes whole numbers only, and a colour whose edit is refused gives
 * the stored colour back to its swatch. Neither changes the model.
 */
export async function keepsTheStoredStyle(
  page: Page,
  { opacity, colour }: { readonly opacity: Locator; readonly colour: Locator },
): Promise<void> {
  for (const text of ['1.9', '1e2']) {
    await opacity.fill(text);
    await opacity.press('Enter');
    await expect(opacity).toHaveValue('255');
  }
  const stored = await colour.inputValue();
  const operations = (url: URL) => url.pathname.endsWith('/operations');
  await page.route(operations, (route) =>
    route.fulfill({
      status: 409,
      json: { statusCode: 409, code: 'ConflictingChange', message: 'changed since it was read' },
    }),
  );
  await colour.fill('#654321');
  const notice = page.getByRole('region', { name: 'Messages' }).getByRole('alert');
  await expect(notice).toContainText('was not done');
  await expect(colour).toHaveValue(stored);
  await notice.getByRole('button', { name: 'Dismiss' }).click();
  await expect(notice).toHaveCount(0);
  await page.unroute(operations);
}

/** The SVG of an open view. */
export function viewCanvas(page: Page, viewId: string): Locator {
  return page.locator(`[data-view="${viewId}"] > div > svg`);
}

/** A figure of an open view, by its text. */
export function figure(page: Page, viewId: string, text: string): Locator {
  return viewCanvas(page, viewId)
    .locator(':scope > g > g:first-child > g')
    .filter({ hasText: new RegExp(`^${text}$`) })
    .first();
}

export const ARCHISURANCE = new URL(
  '../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

/** Imports a copy of Archisurance for a test that edits; the test deletes it afterwards. */
export async function importArchisurance(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/models/import?fileName=Archisurance.archimate', {
    headers: {
      'content-type': 'application/octet-stream',
      accept: 'application/json',
      ...MUTATION_HEADERS,
    },
    data: readFileSync(ARCHISURANCE),
    timeout: 60_000,
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/**
 * What Archi finds wrong in a .archimate file, as the app-api's import checks it before it stores
 * (`loadArchimateFile`): a file it cannot read, or the problems of Archi's model checker. Nothing for
 * a file that Archi opens and would save.
 */
export function archiProblemsOf(bytes: Uint8Array): readonly string[] {
  try {
    return loadArchimateFile(bytes).modelCheck.map((issue) => `${issue.code}: ${issue.message}`);
  } catch (error: unknown) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

/**
 * Exports an edited model and checks the export in the test with the first step of the app-api's
 * import, the reading and Archi's model checker (#232), naming Archi's problems, should there be any.
 * It does not import the export, so the mapping and HealthyData's shapes are not checked here
 * (#235): the operations smoke takes edited models' exports back into HealthyData
 * (`docs/testing.md`, "GUI tests").
 */
export async function exportPassesTheChecker(
  request: APIRequestContext,
  modelId: string,
): Promise<void> {
  const exported = await request.get(`/api/models/${modelId}/export`);
  expect(exported.status()).toBe(200);
  const bytes = await exported.body();
  expect(archiProblemsOf(new Uint8Array(bytes))).toEqual([]);
}

/**
 * The IDs of the models named so: what a test compares before and after an import that must store
 * nothing, as the other workers' imports change the whole list meanwhile (#232).
 */
export async function modelIdsNamed(request: APIRequestContext, name: string): Promise<string[]> {
  const answer = await request.get('/api/models');
  expect(answer.status()).toBe(200);
  const { items } = (await answer.json()) as { items: { id: string; name: string }[] };
  return items
    .filter((item) => item.name === name)
    .map((item) => item.id)
    .sort();
}

/** Deletes a model that a test stored. */
export async function deleteModel(request: APIRequestContext, modelId: string): Promise<void> {
  const response = await request.delete(`/api/models/${encodeURIComponent(modelId)}`, {
    headers: MUTATION_HEADERS,
    timeout: 60_000,
  });
  expect([204, 404]).toContain(response.status());
}

/**
 * Waits until Modern UI's details sheet holds what it reads (#283). Shown, it says "Reading…"
 * until its reads arrive, and then grows to the height of what they hold, so that a tap or a drag
 * on its head before then can land on whatever comes under the finger, as a tap on `Hide the
 * details` once landed in the Documentation field.
 */
export async function detailsRead(sheet: Locator): Promise<void> {
  await expect(sheet.getByText('Reading…', { exact: true })).toHaveCount(0);
}

/** Opens the workbench of a copy of Archisurance, with its Views folder open. */
export async function openModel(page: Page, modelId: string): Promise<void> {
  await page.goto(`/#/models/${encodeURIComponent(modelId)}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Archisurance' })).toBeVisible();
  await expect(treeRow(page, 'Views', 2)).toHaveAttribute('aria-expanded', 'true');
}

/** Handle Claim of Archisurance, the business process that holds Register, Accept, Valuate, and Pay. */
export const HANDLE_CLAIM = '556';

/** A free place in Handle Claim's object of a view, left of its label and above its processes. */
export async function insideHandleClaim(
  page: Page,
  viewId: string,
): Promise<{ x: number; y: number }> {
  const box = await boxOf(figure(page, viewId, 'Handle Claim'));
  return { x: box.x + 30, y: box.y + 10 };
}

/** The types of the stored relationships from Handle Claim to a concept of a copy of Archisurance. */
export async function fromHandleClaim(
  request: APIRequestContext,
  modelId: string,
  conceptId: string,
): Promise<string[]> {
  const response = await request.get(`/api/models/${modelId}/concepts/${conceptId}/relations`);
  expect(response.ok()).toBe(true);
  const { items } = (await response.json()) as {
    items: { relationship: { type: string }; source: { id: string } }[];
  };
  return items
    .filter((item) => item.source.id === HANDLE_CLAIM)
    .map((item) => item.relationship.type);
}

/**
 * Waits until the view editor of the classic shell has the relationship rules (`/api/metamodel`),
 * which the page reads when its first view opens (#565). Until then a connection tool starts
 * nothing, an end of a connection moves nowhere, its menu does not offer to invert it, and a
 * nesting in an element asks no question of ARM: all without a word, so a flow that comes first,
 * as on a busy machine, fails at a later check while the code is correct. Once read, the rules
 * stay for every view of the page.
 *
 * It waits for what a user sees of them: with the Magic Connector in hand, the pointer is "not
 * allowed" over a concept, and a crosshair once a connection may start there. The tool shows a
 * crosshair by itself too, from when it is taken until the pointer moves over the view: so the
 * pointer first goes to a place without a figure, where it is always "not allowed". That place is
 * at the top of the canvas, above the first group of Archisurance's Layered View. The pointer's
 * shape changes only when it moves, so every look moves it by a pixel. Afterwards the selection
 * tool is in hand again, as when the view opened.
 */
export async function rulesRead(page: Page, viewId: string, concept: string): Promise<void> {
  const tool = (name: string) =>
    page.getByRole('complementary', { name: 'Palette' }).getByRole('button', { name, exact: true });
  const canvas = viewCanvas(page, viewId);
  await tool('Magic Connector').click();
  await expect(tool('Magic Connector')).toHaveAttribute('aria-pressed', 'true');
  const box = await boxOf(canvas);
  await page.mouse.move(box.x + box.width - 140, box.y + 4);
  await expect(canvas).toHaveCSS('cursor', 'not-allowed');
  const over = await middleOf(figure(page, viewId, concept));
  let aside = 0;
  await expect
    .poll(
      async () => {
        aside = 1 - aside;
        await page.mouse.move(over.x + aside, over.y);
        return canvas.evaluate((svg) => getComputedStyle(svg).cursor);
      },
      { message: `the relationship rules, by the pointer of a connection tool over ${concept}` },
    )
    .toBe('crosshair');
  await tool('Select').click();
  await expect(tool('Select')).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Opens a submenu of the classic shell's open menu, by its name, and returns it (#610). It opens it
 * as the mouse does: the pointer comes to rest on the submenu's item. It makes no press. Where the
 * window has no room beside the item, the submenu lies over it, and whether the press of a click
 * then still reached the item, or met the open submenu until the test's limit, was a race. A
 * submenu that is open already, by a press or a key, stays as it is.
 *
 * The pointer goes over the edge of the menu to the item, as a mouse crosses the menu, not in one
 * jump from where it was. The page may have taken away what was under the pointer there, as the
 * tree does with "Reading…" once it has read a folder. The browser then reports no leaving, and
 * React passes over the first element that the pointer enters: here the edge, not the item.
 *
 * It goes to the item without Playwright's check that the item gets it (`force`), as the submenu
 * that opens there may take its place at once. Whether the item got it shows by the submenu: when
 * something else lies over the item, or the pointer opens nothing, the helper fails.
 */
export async function openSubmenu(page: Page, name: string): Promise<Locator> {
  // The accessible name of the item ends in the mark of a submenu.
  const item = page.getByRole('menuitem', { name: new RegExp(`^${name}\\W*$`) });
  const submenu = page.getByRole('menu', { name, exact: true });
  await expect(item).toBeVisible();
  if ((await item.getAttribute('aria-expanded')) !== 'true') {
    // Within the menu's padding, where there is no item.
    const menu = await boxOf(page.getByRole('menu').filter({ has: item }));
    await page.mouse.move(menu.x + 2, menu.y + 2);
    await item.hover({ force: true });
  }
  await expect(
    submenu,
    `the submenu "${name}" opens when the pointer rests on its item`,
  ).toBeVisible();
  return submenu;
}

/** Drags a figure by its middle to a point, in steps. */
export async function dragTo(
  page: Page,
  locator: Locator,
  to: { x: number; y: number },
): Promise<void> {
  const from = await middleOf(locator);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

/**
 * How long a flow watches, after a read of the view has reached the page, before it looks at what
 * the read drew. The page draws an answer within a frame or two of its arrival. A guard of a check
 * that the screen kept or shows something: on a busy machine it can only be too short to see what
 * the read changed, which lets a regression pass unseen. It is no wait for a state that a next
 * action needs, such as the end of a view's freeze; a flow waits for that state itself.
 */
export const ANSWER_DRAWN_MS = 400;

/**
 * A read of a view, and a write of a model: what `readsAfterEdits` follows. A dry run of an
 * operation (`dryRun` in its body, as a reconnect or a delete sends before it asks) writes nothing
 * and is followed by no read, so it is no write here.
 */
function editingRequest(request: Request): 'view read' | 'write' | undefined {
  const path = new URL(request.url()).pathname;
  if (request.method() === 'GET' && /^\/api\/models\/[^/]+\/views\/[^/]+$/.test(path)) {
    return 'view read';
  }
  if (request.method() === 'POST' && /^\/api\/models\/[^/]+\/operations$/.test(path)) {
    const body: unknown = request.postDataJSON();
    const dryRun =
      typeof body === 'object' && body !== null && 'dryRun' in body && body.dryRun === true;
    return dryRun ? undefined : 'write';
  }
  return undefined;
}

/**
 * Follows the writes of a page and the reads of a view after them, as `readsAfterEdits` and
 * `quietOf` wait for them (#466, #473): `readsDone` is true once no read of a view and no write is
 * under way, a held one included, and a read of a view that started after the last write ended
 * has been answered with success (a read that failed, or was answered with an error, is followed
 * by a retry, which is waited for). True before the first write. Made before the edits, so that it
 * sees their requests start; the requests are kept by identity, so that one that started before
 * cannot end below zero.
 */
function editsOf(page: Page): { readonly readsDone: () => boolean } {
  /** The order in which requests started and writes ended. */
  let clock = 0;
  const underWay = new Map<Request, { kind: 'view read' | 'write'; startedAt: number }>();
  let lastWriteEndedAt = 0;
  let readAfterLastWrite = true;
  /**
   * The requests answered with success; the answer comes before the request finishes. A 304 is
   * one: the view's reads answer conditionally, and an unrouted page keeps the browser's cache.
   */
  const succeeded = new WeakSet<Request>();
  page.on('response', (response) => {
    if (response.ok() || response.status() === 304) {
      succeeded.add(response.request());
    }
  });
  page.on('request', (started) => {
    const kind = editingRequest(started);
    if (kind !== undefined) {
      clock += 1;
      underWay.set(started, { kind, startedAt: clock });
    }
  });
  const done = (ended: Request) => {
    const entry = underWay.get(ended);
    if (entry === undefined) {
      return;
    }
    underWay.delete(ended);
    if (entry.kind === 'write') {
      clock += 1;
      lastWriteEndedAt = clock;
      readAfterLastWrite = false;
    } else if (entry.startedAt > lastWriteEndedAt && succeeded.has(ended)) {
      readAfterLastWrite = true;
    }
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return { readsDone: () => underWay.size === 0 && readAfterLastWrite };
}

/**
 * Waits for the reads of the view after the edits (#466): the view is read again once the edits'
 * answers are in and a quiet time has passed (`CONFIRMING_READ_QUIET_MS` of the web's
 * `EditingContext`), and a refused edit, or one whose outcome is not known, reads it at once. The
 * wait ends once those reads are done (`editsOf`); then it watches `ANSWER_DRAWN_MS` for the page
 * to draw the last answer. A check after it therefore sees what the reads put on the screen, where
 * a check of the state that the edit drew would pass before the reads arrive. Made before the
 * edits, so that it sees their requests start.
 */
export function readsAfterEdits(page: Page): () => Promise<void> {
  const edits = editsOf(page);
  return async () => {
    await expect
      .poll(edits.readsDone, { message: 'the reads of the view after the edits' })
      .toBe(true);
    await page.waitForTimeout(ANSWER_DRAWN_MS);
  };
}

/**
 * Waits until the page is quiet: the reads of the view after its edits are done (`editsOf`, as
 * `readsAfterEdits` waits for them), and no request has been under way for a while. (Playwright's
 * `waitForLoadState('networkidle')` would not do: it answers at once once the page has loaded.)
 * The reads come first because a quiet time alone can end before the read that confirms an edit
 * (#473): the web starts that read `CONFIRMING_READ_QUIET_MS` after the last answer, later on a
 * busy machine, so the next gesture would meet it. Made before the page opens anything, so that
 * it sees every request start; the requests are kept by identity, not counted. The model's event
 * stream (ADR-0019) is under way as long as the model is open, and is no read. Its pauses of
 * 100 ms are how often it looks, not a limit: it waits for three looks in a row without a request,
 * within the test's timeout.
 * It expects a read of a view after every write, so use it only in a flow whose writes change a
 * view that is open; a write that changes nothing or only the model, or one refused with a status
 * other than 409, 404, or 403, has none, and the wait then fails at its limit.
 */
export function quietOf(page: Page): () => Promise<void> {
  const edits = editsOf(page);
  const underWay = new Set<Request>();
  page.on('request', (started) => {
    if (started.resourceType() !== 'eventsource') {
      underWay.add(started);
    }
  });
  const done = (ended: Request) => {
    underWay.delete(ended);
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return async () => {
    for (let quiet = 0; quiet < 3;) {
      await expect
        .poll(edits.readsDone, { message: 'the reads of the view after the edits' })
        .toBe(true);
      await page.waitForTimeout(100);
      quiet = underWay.size === 0 && edits.readsDone() ? quiet + 1 : 0;
    }
  };
}
