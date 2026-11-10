// Quick edits in a row keep the user's own edits (performance plan, workset A2; issue #67): a read
// of the view that began before a later edit was stored must not take that edit off the screen,
// and an edit that the app-api refuses must not take the stored one before it off the screen. The
// flows hold the answers of the view's reads and of the writes so that they arrive in the order
// that makes the fault of the plan's section 3.1 certain: the read after the first edit is let
// through once the second edit is on the screen and stored, but not yet answered. They fail on the
// web before the fix of issue #69, and are marked so (`test.fail`): Playwright then expects the
// failure, and reports the flow as failed once it passes, which is the moment to take the marks
// off; QUICK_EDITS_FIXED=1 runs them without the marks, to see what still fails. On a copy of
// Archisurance that each flow imports and deletes again.

import { expect, test, type Page, type Route } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  figure,
  importArchisurance,
  middleOf,
  openModel,
  treeRow,
  viewCanvas,
} from '../support.ts';

const LAYERED = '4056';
/** The fault that the flows meet until issue #69 is fixed; `test.fail` expects it. */
const FAULT = "A read older than the screen's own edits is shown (issue #69).";
const EXPECT_FAULT = process.env.QUICK_EDITS_FIXED !== '1';

type Kind = 'view read' | 'write';

/**
 * The answers of the view's reads and of the writes, held until the flow lets them through. A held
 * request is sent to the app-api at once, so its answer is the state of that moment; only its
 * arrival in the page waits. A kind that is not held passes.
 */
class Holds {
  private readonly held: { kind: Kind; release: () => void }[] = [];
  private readonly holding = new Set<Kind>();
  private refuse: ((route: Route) => Promise<void>) | undefined;

  static async on(page: Page): Promise<Holds> {
    const holds = new Holds();
    await page.route(/\/api\/models\/[^/]+\/(views\/[^/?]+|operations)$/, (route) =>
      holds.handle(route),
    );
    return holds;
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const kind: Kind | undefined =
      request.method() === 'POST' && request.url().endsWith('/operations')
        ? 'write'
        : request.method() === 'GET' && !request.url().endsWith('/operations')
          ? 'view read'
          : undefined;
    if (kind === 'write' && this.refuse !== undefined) {
      const refuse = this.refuse;
      this.refuse = undefined;
      await refuse(route);
      return;
    }
    if (kind === undefined || !this.holding.has(kind)) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    await new Promise<void>((release) => {
      this.held.push({ kind, release });
    });
    // The page may have given the request up meanwhile; then there is nothing to deliver.
    await route.fulfill({ response }).catch(() => undefined);
  }

  hold(kind: Kind): void {
    this.holding.add(kind);
  }

  pass(kind: Kind): void {
    this.holding.delete(kind);
  }

  /** The next write is refused as a conflict, after a moment, without reaching the app-api. */
  refuseNextWrite(): void {
    this.refuse = async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'ConflictingChange', message: 'Refused by the flow' }),
      });
    };
  }

  /** Waits until `count` answers of a kind are held. */
  async arrived(kind: Kind, count = 1): Promise<void> {
    await expect
      .poll(() => this.held.filter((each) => each.kind === kind).length, {
        message: `${String(count)} held ${kind}(s)`,
      })
      .toBeGreaterThanOrEqual(count);
  }

  /** Lets the oldest held answer of a kind through. */
  release(kind: Kind): void {
    const index = this.held.findIndex((each) => each.kind === kind);
    if (index < 0) {
      throw new Error(`no held ${kind}`);
    }
    const [entry] = this.held.splice(index, 1);
    entry?.release();
  }

  /** Lets everything through, now and from now on. */
  releaseAll(): void {
    this.holding.clear();
    this.refuse = undefined;
    for (const entry of this.held.splice(0)) {
      entry.release();
    }
  }
}

declare global {
  interface Window {
    __quickEdits?: {
      /** A watched node's appearance when it changed: the time, the ID, the appearance. */
      changes: [number, string, string][];
      /** The user's presses, releases, and keys, with their times. */
      input: ['down' | 'up' | 'key', number][];
    };
  }
}

/**
 * Watches the nodes of the given IDs in the view: their place and size (the transform and the
 * box, which a bendpoint moves too), from every change of the SVG, with the user's input beside
 * it, so that a change that no gesture or key made stands out.
 */
async function watch(page: Page, viewId: string, ids: readonly string[]): Promise<void> {
  await page.evaluate(
    ({ view, watched }) => {
      const svg = document.querySelector(`[data-view="${view}"] > svg`);
      if (svg === null) {
        throw new Error(`no view ${view}`);
      }
      const state: NonNullable<Window['__quickEdits']> = { changes: [], input: [] };
      window.__quickEdits = state;
      const last = new Map<string, string>();
      const look = () => {
        const now = performance.now();
        for (const id of watched) {
          const node = svg.querySelector(`g[data-id="${id}"]`);
          let appearance = 'none';
          if (node instanceof SVGGraphicsElement) {
            const box = node.getBBox();
            appearance = `${node.getAttribute('transform') ?? ''}|${String(Math.round(box.x))},${String(Math.round(box.y))},${String(Math.round(box.width))},${String(Math.round(box.height))}`;
          }
          if (last.get(id) !== appearance) {
            last.set(id, appearance);
            state.changes.push([now, id, appearance]);
          }
        }
      };
      look();
      new MutationObserver(look).observe(svg, {
        subtree: true,
        childList: true,
        attributes: true,
      });
      window.addEventListener(
        'pointerdown',
        () => state.input.push(['down', performance.now()]),
        true,
      );
      window.addEventListener('pointerup', () => state.input.push(['up', performance.now()]), true);
      window.addEventListener('keydown', () => state.input.push(['key', performance.now()]), true);
    },
    { view: viewId, watched: ids },
  );
}

/** The changes of appearance that no gesture or key of the user made: the reads' doing. */
async function changesByReads(page: Page): Promise<{ id: string; appearance: string }[]> {
  return page.evaluate(() => {
    const state = window.__quickEdits;
    if (state === undefined) {
      return [];
    }
    const downs = state.input.filter(([kind]) => kind === 'down').map(([, at]) => at);
    const ups = state.input.filter(([kind]) => kind === 'up').map(([, at]) => at);
    const keys = state.input.filter(([kind]) => kind === 'key').map(([, at]) => at);
    // A release's or a key's own render follows the event within a frame or two.
    const byTheUser = (at: number) =>
      downs.some((down, index) => at >= down && at <= (ups[index] ?? Infinity) + 50) ||
      keys.some((key) => at >= key && at <= key + 50);
    const previous = new Map<string, string>();
    const byReads: { id: string; appearance: string }[] = [];
    for (const [at, id, appearance] of state.changes) {
      const before = previous.get(id);
      previous.set(id, appearance);
      if (before !== undefined && before !== appearance && !byTheUser(at)) {
        byReads.push({ id, appearance });
      }
    }
    return byReads;
  });
}

/** A drag with the mouse in six steps. */
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.mouse.up();
}

const xOf = (transform: string | null) => Number(/translate\(([-\d.]+)/.exec(transform ?? '')?.[1]);

/** The IDs of the connections drawn in the view. */
async function connectionIds(page: Page, viewId: string): Promise<string[]> {
  return viewCanvas(page, viewId)
    .locator(':scope > g > g:nth-child(2) > [data-id]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-id') ?? ''));
}

let modelId = '';
let holds: Holds;

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  holds = await Holds.on(page);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
  // The first edit of a model is slower than the ones after it, so it is not part of a flow: one
  // drag of Client, which also puts it on the grid, so that the drags of a flow move it by whole
  // steps (Client sits at 390 in the file; the grid is 12).
  const client = figure(page, LAYERED, 'Client');
  await drag(page, await middleOf(client), 12, 0);
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(xOf(await client.getAttribute('transform')) % 12).toBe(0);
});

test.afterEach(async ({ request }) => {
  holds.releaseAll();
  await deleteModel(request, modelId);
});

test('quick drags of one object end where they were dropped, and the object never moves by itself', async ({
  page,
}) => {
  test.fail(EXPECT_FAULT, FAULT);
  const client = figure(page, LAYERED, 'Client');
  const id = (await client.getAttribute('data-id')) ?? '';
  const start = xOf(await client.getAttribute('transform'));
  const centre = await middleOf(client);
  await watch(page, LAYERED, [id]);

  // Drag 1 is stored; the read after it is held.
  holds.hold('view read');
  await drag(page, centre, 24, 0);
  await holds.arrived('view read');
  // Drag 2 is on the screen and stored, but its answer is held; now the read after drag 1 arrives.
  holds.hold('write');
  await drag(page, { x: centre.x + 24, y: centre.y }, 24, 0);
  await holds.arrived('write');
  holds.release('view read');
  // The object stays where drag 2 dropped it.
  await page.waitForTimeout(400);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(48);
  // Drag 3, from where the user sees the object.
  await drag(page, { x: centre.x + 48, y: centre.y }, 24, 0);
  holds.releaseAll();
  await page.waitForLoadState('networkidle');
  await expect.poll(async () => xOf(await client.getAttribute('transform')) - start).toBe(72);
  expect(await changesByReads(page)).toEqual([]);
});

test('quick resizes keep their size', async ({ page }) => {
  test.fail(EXPECT_FAULT, FAULT);
  const client = figure(page, LAYERED, 'Client');
  const id = (await client.getAttribute('data-id')) ?? '';
  await client.click({ position: { x: 20, y: 30 } });
  const handles = viewCanvas(page, LAYERED).locator('[data-handle="primary"]');
  await expect(handles).toHaveCount(8);
  const size = async () => {
    const box = await boxOf(client);
    return `${String(Math.round(box.width))}x${String(Math.round(box.height))}`;
  };
  const before = await size();
  await watch(page, LAYERED, [id]);
  // The south-east handle is the fifth: it moves into the free space right of Client.
  holds.hold('view read');
  await drag(page, await middleOf(handles.nth(4)), 24, 12);
  await holds.arrived('view read');
  const afterFirst = await size();
  expect(afterFirst).not.toBe(before);
  holds.hold('write');
  await drag(page, await middleOf(handles.nth(4)), 24, 12);
  await holds.arrived('write');
  const afterSecond = await size();
  expect(afterSecond).not.toBe(afterFirst);
  holds.release('view read');
  await page.waitForTimeout(400);
  expect(await size()).toBe(afterSecond);
  holds.releaseAll();
  await page.waitForLoadState('networkidle');
  await expect.poll(size).toBe(afterSecond);
  expect(await changesByReads(page)).toEqual([]);
});

test('quick bendpoint drags keep their place', async ({ page }) => {
  test.fail(EXPECT_FAULT, FAULT);
  const canvas = viewCanvas(page, LAYERED);
  const known = new Set(await connectionIds(page, LAYERED));
  // A new association, so that the connection has no bendpoints yet.
  const client = await middleOf(figure(page, LAYERED, 'Client'));
  const archisurance = await middleOf(figure(page, LAYERED, 'Archisurance'));
  await page.getByRole('button', { name: 'Association relation', exact: true }).click();
  await page.mouse.click(client.x, client.y);
  await page.mouse.click(archisurance.x, archisurance.y);
  await expect(page.getByRole('button', { name: 'Undo Create Connection' })).toBeVisible();
  const handle = (kind: 'create' | 'move') => canvas.locator(`[data-bendpoint="${kind}"]`);
  await expect(handle('create')).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  const id = (await connectionIds(page, LAYERED)).find((each) => !known.has(each)) ?? '';
  expect(id).not.toBe('');
  await watch(page, LAYERED, [id]);
  // Bendpoint drag 1 adds a bendpoint; the read after it is held.
  holds.hold('view read');
  const middle = await middleOf(handle('create').first());
  await drag(page, middle, -120, 40);
  await expect(page.getByRole('button', { name: 'Undo Create Bendpoint' })).toBeVisible();
  await holds.arrived('view read');
  // Bendpoint drag 2 moves it; its answer is held; now the read after drag 1 arrives.
  holds.hold('write');
  const bendpoint = await middleOf(handle('move').first());
  await drag(page, bendpoint, -60, 0);
  await holds.arrived('write');
  const movedTo = Math.round((await middleOf(handle('move').first())).x);
  expect(movedTo).not.toBe(Math.round(bendpoint.x));
  holds.release('view read');
  await page.waitForTimeout(400);
  expect(Math.round((await middleOf(handle('move').first())).x)).toBe(movedTo);
  holds.releaseAll();
  await page.waitForLoadState('networkidle');
  await expect
    .poll(async () => Math.round((await middleOf(handle('move').first())).x))
    .toBe(movedTo);
  expect(await changesByReads(page)).toEqual([]);
});

test('quick moves by the keys keep their place', async ({ page }) => {
  test.fail(EXPECT_FAULT, FAULT);
  const client = figure(page, LAYERED, 'Client');
  const id = (await client.getAttribute('data-id')) ?? '';
  const start = xOf(await client.getAttribute('transform'));
  await client.click({ position: { x: 20, y: 30 } });
  await expect(
    page.getByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
  ).toBeVisible();
  await watch(page, LAYERED, [id]);
  // The keys' moves are sent once they rest for a moment; the read after the first is held.
  holds.hold('view read');
  await page.keyboard.press('ArrowRight');
  await holds.arrived('view read');
  holds.hold('write');
  await page.keyboard.press('ArrowRight');
  await holds.arrived('write');
  holds.release('view read');
  await page.waitForTimeout(400);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(2);
  holds.releaseAll();
  await page.waitForLoadState('networkidle');
  await expect.poll(async () => xOf(await client.getAttribute('transform')) - start).toBe(2);
  expect(await changesByReads(page)).toEqual([]);
});

test('a drag that the app-api refuses leaves the stored drag before it where it was dropped', async ({
  page,
}) => {
  test.fail(EXPECT_FAULT, FAULT);
  const client = figure(page, LAYERED, 'Client');
  const id = (await client.getAttribute('data-id')) ?? '';
  const start = xOf(await client.getAttribute('transform'));
  const centre = await middleOf(client);
  await watch(page, LAYERED, [id]);
  // Drag 1 is stored; the read after it is held.
  holds.hold('view read');
  await drag(page, centre, 24, 0);
  await holds.arrived('view read');
  // Drag 2 is refused.
  holds.refuseNextWrite();
  await drag(page, { x: centre.x + 24, y: centre.y }, 24, 0);
  await expect(page.getByText(/Move\/Resize was not done/)).toBeVisible();
  // The object stands where drag 1 dropped it, not where it was before drag 1.
  await page.waitForTimeout(400);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(24);
  holds.releaseAll();
  await page.waitForLoadState('networkidle');
  await expect.poll(async () => xOf(await client.getAttribute('transform')) - start).toBe(24);
  const byReads = await changesByReads(page);
  expect(byReads.filter((each) => xOf(each.appearance) - start !== 24)).toEqual([]);
});
