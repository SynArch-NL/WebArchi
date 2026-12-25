// Quick edits in a row keep the user's own edits (performance plan, worksets A2 and B; issues #67,
// #69, and #107): a read of the view that began before a later edit was stored must not take that
// edit off the screen, also while ARM's question of a move into an element is open, and an edit
// that the app-api refuses must not take the stored one before it off the screen, while the edits
// that wait behind it are dropped with one message (decision 10 of the plan). An edit whose answer
// is lost, or is `StorageUnavailable`, may be stored: the view takes no change until a read after
// it is shown, and then shows what is stored, the relations that ARM added included. The flows
// hold the answers of the view's reads and of the writes so that they arrive in the order that
// made the fault of the plan's section 3.1 certain before the fix: the read after the first edit is
// let through once the second edit is on the screen and stored, but not yet answered. A text under
// edit in the properties, the tree, and the view keeps what was typed when such a read arrives. On
// a copy of Archisurance that each flow imports and deletes again.

import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';

import {
  ANSWER_DRAWN_MS,
  boxOf,
  deleteModel,
  dragTo,
  figure,
  fromHandleClaim,
  importArchisurance,
  insideHandleClaim,
  middleOf,
  openModel,
  propertiesTab,
  readsAfterEdits,
  rulesRead,
  treeRow,
  viewCanvas,
} from '../support.ts';

const LAYERED = '4056';
/** The object of Handle Claim in the Layered View. */
const HANDLE_CLAIM_OBJECT = '4088';
/** The object of Customer Information Service in the Layered View, and its concept. */
const SERVICE_OBJECT = '4080';
const SERVICE = '1214';

type Kind = 'view read' | 'write';
/** The address of a read of a view (`GET`), as `Holds` routes it. */
const VIEW_READ = /\/api\/models\/[^/]+\/views\/[^/?]+$/;

/*
 * The pauses below, and `ANSWER_DRAWN_MS` of the support (how long a flow watches, after a held
 * read of the view or a refusal has reached the page, that it moves nothing on the screen), are
 * guards of something that must not happen, not waits for a state: each starts once what it
 * watches has reached the page, and then looks whether the page changed what it must keep or
 * started what it must not. A busy machine can only make such a pause too short to see a late
 * change, which lets a regression pass unseen; it cannot fail code that is correct.
 */
/**
 * How long a flow watches, after a write's answer has reached the page, that no read of the view
 * starts. A read after an answer starts after a quiet time of 200 ms (`CONFIRMING_READ_QUIET_MS` of
 * the web's `EditingContext`); 700 ms leaves it a margin of half a second.
 */
const NO_READ_MS = 700;
/**
 * How long a flow watches, after a drag, that the view did not take it. A view that takes a drag
 * shows it while the pointer moves, before the release.
 */
const DRAG_SHOWN_MS = 300;

/**
 * The answers of the view's reads and of the writes, held until the flow lets them through. A held
 * request is sent to the app-api at once, so its answer is the state of that moment; only its
 * arrival in the page waits. A kind that is not held passes.
 */
class Holds {
  /** The held answers; `release` lets one through and settles once it has reached the page. */
  private readonly held: { kind: Kind; release: () => Promise<void> }[] = [];
  private readonly holding = new Set<Kind>();
  /** How many requests of each kind the page has made. */
  private readonly counts: Record<Kind, number> = { 'view read': 0, write: 0 };
  /** What answers the next requests of a kind instead of the app-api, in order. */
  private readonly next: Record<Kind, ((route: Route) => Promise<void>)[]> = {
    'view read': [],
    write: [],
  };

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
    if (kind !== undefined) {
      this.counts[kind] += 1;
    }
    const answer = kind === undefined ? undefined : this.next[kind].shift();
    if (answer !== undefined) {
      await answer(route);
      return;
    }
    if (kind === undefined || !this.holding.has(kind)) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    await this.heldUntilReleased(kind, () => route.fulfill({ response }));
  }

  /**
   * Holds a request of a kind until the flow releases it, and then answers it with `deliver`; the
   * release settles once the answer has reached the page.
   */
  private async heldUntilReleased(kind: Kind, deliver: () => Promise<void>): Promise<void> {
    const { promise: reached, resolve: delivered } = Promise.withResolvers<undefined>();
    await new Promise<void>((release) => {
      this.held.push({
        kind,
        release: () => {
          release();
          return reached;
        },
      });
    });
    // The page may have given the request up meanwhile; then there is nothing to deliver.
    await deliver().catch(() => undefined);
    delivered(undefined);
  }

  hold(kind: Kind): void {
    this.holding.add(kind);
  }

  /** How many requests of a kind the page has made so far. */
  seen(kind: Kind): number {
    return this.counts[kind];
  }

  /** Answers a request with the app-api's error envelope, without the app-api. */
  private static answer(route: Route, status: number, code: string, message: string) {
    return route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({ code, message }),
    });
  }

  /**
   * The next write is refused as a conflict after 150 ms, as a late answer, without reaching the
   * app-api: a refusal that stores nothing.
   */
  refuseNextWrite(): void {
    this.next.write.push(async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await Holds.answer(route, 409, 'ConflictingChange', 'Refused by the flow');
    });
  }

  /**
   * The next write is refused as `refuseNextWrite` refuses it, but held as a write until the flow
   * releases it, so that the flow can make the edits behind it meanwhile, however long they take.
   */
  refuseNextWriteWhenReleased(): void {
    this.next.write.push((route) =>
      this.heldUntilReleased('write', () =>
        Holds.answer(route, 409, 'ConflictingChange', 'Refused by the flow'),
      ),
    );
  }

  /**
   * The outcome of the next write is not known to the page: `after storing`, the write reaches
   * the app-api, which stores it, and then the connection fails before its answer arrives; `as
   * StorageUnavailable`, the answer is `503 StorageUnavailable` and the write never reaches the
   * app-api, as when something in front of it answers.
   */
  loseNextWrite(how: 'after storing' | 'as StorageUnavailable'): void {
    this.next.write.push(async (route) => {
      if (how === 'after storing') {
        await route.fetch();
        await route.abort('failed');
        return;
      }
      await Holds.answer(route, 503, 'StorageUnavailable', 'Lost by the flow');
    });
  }

  /** The next `times` reads of the view fail with `503 StorageUnavailable`, unseen by the app-api. */
  failNextViewReads(times: number): void {
    for (let count = 0; count < times; count += 1) {
      this.next['view read'].push((route) =>
        Holds.answer(route, 503, 'StorageUnavailable', 'Failed by the flow'),
      );
    }
  }

  /** Waits until `count` answers of a kind are held. */
  async arrived(kind: Kind, count = 1): Promise<void> {
    await expect
      .poll(() => this.held.filter((each) => each.kind === kind).length, {
        message: `${String(count)} held ${kind}(s)`,
      })
      .toBeGreaterThanOrEqual(count);
  }

  /** Lets the oldest held answer of a kind through; settles once it has reached the page. */
  async release(kind: Kind): Promise<void> {
    const index = this.held.findIndex((each) => each.kind === kind);
    if (index < 0) {
      throw new Error(`no held ${kind}`);
    }
    const [entry] = this.held.splice(index, 1);
    await entry?.release();
  }

  /**
   * Lets everything through, now and from now on; settles once the held answers have reached the
   * page.
   */
  async releaseAll(): Promise<void> {
    this.holding.clear();
    this.next['view read'].length = 0;
    this.next.write.length = 0;
    await Promise.all(this.held.splice(0).map((entry) => entry.release()));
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
      const svg = document.querySelector(`[data-view="${view}"] > div > svg`);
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

/**
 * A drag with the mouse, pressed again until the view takes it: after an edit whose outcome is not
 * known the view takes no change until a read shows what is stored (ADR-0008). A press on a frozen
 * view only selects, and its release ends no edit; a view that takes the drag shows it within a
 * frame. So this waits for the end of the freeze, not for a time. A drag is tried again only while
 * the target is still where it was before the first, so that a drag shown late is not made twice.
 */
async function dragOnceTaken(page: Page, target: Locator, dx: number, dy: number) {
  const before = await target.getAttribute('transform');
  await expect(async () => {
    if ((await target.getAttribute('transform')) !== before) {
      return;
    }
    const from = await middleOf(target);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => target.getAttribute('transform'), { timeout: 1_000 }).not.toBe(before);
    // The suite's limit for a wait (`expect`), which `toPass` does not take by itself: a view that
    // never takes the drag fails here, named, and not at the test's timeout.
  }).toPass({ timeout: 20_000 });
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
/** Waits for the reads of the view after the edits (`readsAfterEdits`), held ones released. */
let afterTheReads: () => Promise<void>;

interface StoredComponent {
  id: string;
  children?: StoredComponent[];
}

/** The ID of the stored parent of an object of the Layered View; `view` for the view itself. */
async function storedParentOf(request: APIRequestContext, objectId: string): Promise<string> {
  const response = await request.get(`/api/models/${modelId}/views/${LAYERED}`);
  expect(response.ok()).toBe(true);
  const { view } = (await response.json()) as { view: StoredComponent };
  const find = (parent: StoredComponent): string | undefined => {
    for (const child of parent.children ?? []) {
      if (child.id === objectId) {
        return parent.id === LAYERED ? 'view' : parent.id;
      }
      const found = find(child);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  return find(view) ?? 'nowhere';
}

test.beforeEach(async ({ page, request }) => {
  modelId = await importArchisurance(request);
  holds = await Holds.on(page);
  afterTheReads = readsAfterEdits(page);
  await openModel(page, modelId);
  await treeRow(page, 'Layered View', 3).dblclick();
  await expect(figure(page, LAYERED, 'Client')).toBeVisible();
  // The first edit of a model is slower than the ones after it, so it is not part of a flow: one
  // drag of Client, which also puts it on the grid, so that the drags of a flow move it by whole
  // steps (Client sits at 390 in the file; the grid is 12).
  const client = figure(page, LAYERED, 'Client');
  await drag(page, await middleOf(client), 12, 0);
  await expect(page.getByRole('button', { name: 'Undo Move/Resize' })).toBeVisible();
  await afterTheReads();
  expect(xOf(await client.getAttribute('transform')) % 12).toBe(0);
});

test.afterEach(async ({ request }) => {
  await holds.releaseAll();
  await deleteModel(request, modelId);
});

test('quick drags of one object end where they were dropped, and the object never moves by itself', async ({
  page,
}) => {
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
  await holds.release('view read');
  // The object stays where drag 2 dropped it.
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(48);
  // Drag 3, from where the user sees the object.
  await drag(page, { x: centre.x + 48, y: centre.y }, 24, 0);
  await holds.releaseAll();
  await afterTheReads();
  expect(xOf(await client.getAttribute('transform')) - start).toBe(72);
  expect(await changesByReads(page)).toEqual([]);
});

test('quick resizes keep their size', async ({ page }) => {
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
  await holds.release('view read');
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  expect(await size()).toBe(afterSecond);
  await holds.releaseAll();
  await afterTheReads();
  expect(await size()).toBe(afterSecond);
  expect(await changesByReads(page)).toEqual([]);
});

test('quick bendpoint drags keep their place', async ({ page }) => {
  await rulesRead(page, LAYERED, 'Client');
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
  await afterTheReads();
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
  await holds.release('view read');
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  expect(Math.round((await middleOf(handle('move').first())).x)).toBe(movedTo);
  await holds.releaseAll();
  await afterTheReads();
  expect(Math.round((await middleOf(handle('move').first())).x)).toBe(movedTo);
  expect(await changesByReads(page)).toEqual([]);
});

test('quick moves by the keys keep their place', async ({ page }) => {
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
  await holds.release('view read');
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(2);
  await holds.releaseAll();
  await afterTheReads();
  expect(xOf(await client.getAttribute('transform')) - start).toBe(2);
  expect(await changesByReads(page)).toEqual([]);
});

test('a drag that the app-api refuses leaves the stored drag before it where it was dropped, and drops the drag behind it', async ({
  page,
}) => {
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
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(24);
  await holds.releaseAll();
  await afterTheReads();
  expect(xOf(await client.getAttribute('transform')) - start).toBe(24);
  const byReads = await changesByReads(page);
  expect(byReads.filter((each) => xOf(each.appearance) - start !== 24)).toEqual([]);

  // Drag 3 is refused late, while drag 4 waits behind it: drag 4 is not made, one message says
  // so, and the object stands where drag 1 left it. The notice of the refusal above moved the view
  // down on the screen, so the presses take the object's place anew. The refusal is held until
  // drag 4 is on the screen.
  holds.refuseNextWriteWhenReleased();
  await drag(page, await middleOf(client), 24, 0);
  await holds.arrived('write');
  await drag(page, await middleOf(client), 24, 0);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(72);
  await holds.release('write');
  await expect(page.getByText(/Move\/Resize was not done/).last()).toBeVisible();
  await expect(page.getByText('The edit of this view after it was not done either.')).toBeVisible();
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  expect(xOf(await client.getAttribute('transform')) - start).toBe(24);
  await holds.releaseAll();
  await afterTheReads();
  expect(xOf(await client.getAttribute('transform')) - start).toBe(24);
});

test('a read that arrives while ARM asks about a move into an element leaves the move on the screen', async ({
  page,
  request,
}) => {
  await rulesRead(page, LAYERED, 'Client');
  const client = figure(page, LAYERED, 'Client');
  // Its label runs over three lines: the figure by its ID.
  const service = viewCanvas(page, LAYERED).locator(`[data-id="${SERVICE_OBJECT}"]`);
  await watch(page, LAYERED, [SERVICE_OBJECT]);
  // Drag 1 is stored; the read after it is held.
  holds.hold('view read');
  await drag(page, await middleOf(client), 24, 0);
  await holds.arrived('view read');
  // Drag 2 moves the service into Handle Claim, and ARM asks which relationship to add; now the
  // read after drag 1 arrives, while the question is open.
  await dragTo(page, service, await insideHandleClaim(page, LAYERED));
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(dialog).toBeVisible();
  const dropped = await service.getAttribute('transform');
  await holds.release('view read');
  await page.waitForTimeout(ANSWER_DRAWN_MS);
  // The service stays where it was dropped, and the question stays open.
  expect(await service.getAttribute('transform')).toBe(dropped);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog).toHaveCount(0);
  await holds.releaseAll();
  await afterTheReads();
  // Stored: the service in Handle Claim, with the relationship that ARM added.
  await expect.poll(() => storedParentOf(request, SERVICE_OBJECT)).toBe(HANDLE_CLAIM_OBJECT);
  expect(await fromHandleClaim(request, modelId, SERVICE)).toEqual(['RealizationRelationship']);
  expect(await changesByReads(page)).toEqual([]);
});

test('a write answered while ARM asks about a later move starts no read, and one read follows the answer', async ({
  page,
  request,
}) => {
  await rulesRead(page, LAYERED, 'Client');
  // Drag 1 of Client is sent; its answer is held. Drag 2 moves the service into Handle Claim, and
  // ARM asks; now drag 1 is answered, while the question is open.
  const client = figure(page, LAYERED, 'Client');
  const service = viewCanvas(page, LAYERED).locator(`[data-id="${SERVICE_OBJECT}"]`);
  holds.hold('write');
  await drag(page, await middleOf(client), 24, 0);
  await holds.arrived('write');
  await dragTo(page, service, await insideHandleClaim(page, LAYERED));
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await expect(dialog).toBeVisible();
  const readsBefore = holds.seen('view read');
  await holds.release('write');
  // The reads after drag 1 wait until the question is answered and its edit is done (phase C).
  await page.waitForTimeout(NO_READ_MS);
  expect(holds.seen('view read')).toBe(readsBefore);
  await expect(dialog).toBeVisible();
  await holds.releaseAll();
  // No read of the view is under way here (the count above stayed), so the first that answers is
  // the read after the two edits.
  const readAnswered = page.waitForResponse(
    (response) => response.request().method() === 'GET' && VIEW_READ.test(response.url()),
  );
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => storedParentOf(request, SERVICE_OBJECT)).toBe(HANDLE_CLAIM_OBJECT);
  // One read of the view for the two edits: it starts a quiet time after the answer, which the
  // stored parent above can precede, and no second one follows it. The guard starts when that
  // read is answered, since only its answer, or what follows it, could start a second one.
  await readAnswered;
  expect(holds.seen('view read')).toBe(readsBefore + 1);
  await page.waitForTimeout(NO_READ_MS);
  expect(holds.seen('view read')).toBe(readsBefore + 1);
});

test('an edit whose answer is lost ends with the screen showing what is stored, and the view takes no change until then', async ({
  page,
  request,
}) => {
  await rulesRead(page, LAYERED, 'Client');
  const client = figure(page, LAYERED, 'Client');
  const service = viewCanvas(page, LAYERED).locator(`[data-id="${SERVICE_OBJECT}"]`);
  const start = xOf(await client.getAttribute('transform'));
  // The service's relations are on the screen before the edit, so that the one ARM adds can only
  // come from a read after it.
  await service.click({ position: { x: 20, y: 30 } });
  await propertiesTab(page, 'Analysis').click();
  const relations = page.getByRole('list', { name: 'Model Relations:' });
  const realization = relations.getByRole('button', {
    name: 'Realization relation (Handle Claim - Customer Information Service)',
  });
  await expect(relations).toBeVisible();
  await expect(realization).toHaveCount(0);
  const clientId = (await client.getAttribute('data-id')) ?? '';
  await watch(page, LAYERED, [SERVICE_OBJECT, clientId]);

  // The move into Handle Claim, with ARM's relationship, is stored, but its answer is lost; the
  // reads of the view after it are held.
  holds.hold('view read');
  holds.loseNextWrite('after storing');
  await dragTo(page, service, await insideHandleClaim(page, LAYERED));
  const dialog = page.getByRole('dialog', { name: 'New Relationship' });
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText(/Whether Move\/Resize was done is not known/)).toBeVisible();
  await holds.arrived('view read');
  // The model is read again at once: the service's relations show the one ARM added while the
  // view's read is still held. The view itself takes no change meanwhile: a drag changes nothing.
  // The notice moved the view down on the screen, so the press takes the object's place anew.
  await expect(realization).toBeVisible();
  const shown = await service.getAttribute('transform');
  await drag(page, await middleOf(service), 24, 24);
  await page.waitForTimeout(DRAG_SHOWN_MS);
  expect(await service.getAttribute('transform')).toBe(shown);
  // The view's read arrives: the view shows what is stored, and takes changes again. Nothing on
  // the screen says when that read has been shown, so the drag is pressed again until the view
  // takes it, which is the end of the freeze.
  await holds.releaseAll();
  expect(await storedParentOf(request, SERVICE_OBJECT)).toBe(HANDLE_CLAIM_OBJECT);
  await dragOnceTaken(page, client, 24, 0);
  await expect.poll(async () => xOf(await client.getAttribute('transform')) - start).toBe(24);
  await afterTheReads();

  // A drag answered `StorageUnavailable` without being stored, whose read after it fails twice:
  // the first attempt and the query's own retry, so that the view's own retry, a second later,
  // is the read that shows what is stored. Until then the view keeps the drag and takes no
  // change; that read shows the place before the drag.
  holds.loseNextWrite('as StorageUnavailable');
  holds.failNextViewReads(2);
  await drag(page, await middleOf(client), 24, 0);
  await expect(page.getByText(/Whether Move\/Resize was done is not known/).last()).toBeVisible();
  expect(xOf(await client.getAttribute('transform')) - start).toBe(48);
  const frozen = await client.getAttribute('transform');
  await drag(page, await middleOf(client), 24, 0);
  await page.waitForTimeout(DRAG_SHOWN_MS);
  expect(await client.getAttribute('transform')).toBe(frozen);
  await expect.poll(async () => xOf(await client.getAttribute('transform')) - start).toBe(24);
  await holds.releaseAll();
  await afterTheReads();
  expect(xOf(await client.getAttribute('transform')) - start).toBe(24);
  // No read moved the service, and the only move of Client by a read is the one back to what is
  // stored.
  const byReads = await changesByReads(page);
  expect(byReads.filter((each) => each.id === SERVICE_OBJECT)).toEqual([]);
  expect(byReads.filter((each) => xOf(each.appearance) - start !== 24)).toEqual([]);
});

test('a text under edit keeps what was typed when a read arrives: the properties, the tree, and the view', async ({
  page,
}) => {
  // Each time: a drag is stored and the read after it is held; the user types meanwhile; the read
  // arrives; what was typed stays.
  const client = figure(page, LAYERED, 'Client');
  const dragWithHeldRead = async () => {
    holds.hold('view read');
    await drag(page, await middleOf(client), 24, 0);
    await holds.arrived('view read');
  };
  const letTheReadArrive = async () => {
    await holds.releaseAll();
    await afterTheReads();
  };

  // The name field of the properties.
  await client.click({ position: { x: 20, y: 30 } });
  const name = page.getByRole('textbox', { name: 'Name' });
  await expect(name).toHaveValue('Client');
  await dragWithHeldRead();
  await name.fill('Client typed');
  await letTheReadArrive();
  await expect(name).toHaveValue('Client typed');
  // Back to the stored name: an unchanged text makes no edit.
  await name.fill('Client');
  await page.keyboard.press('Tab');

  // The tree's rename, by F2 on a row.
  await dragWithHeldRead();
  const row = treeRow(page, 'Layered View', 3);
  await row.click();
  await row.press('F2');
  const rename = page.getByRole('textbox', { name: 'New name' });
  await rename.fill('Layered typed');
  await letTheReadArrive();
  await expect(rename).toHaveValue('Layered typed');
  await rename.press('Escape');

  // The view's label editor, by F2 on a selected figure.
  await dragWithHeldRead();
  const insurant = figure(page, LAYERED, 'Insurant');
  await insurant.click({ position: { x: 20, y: 30 } });
  await page.keyboard.press('F2');
  const label = page.getByRole('textbox', { name: 'Label' });
  await label.fill('Insurant typed');
  await letTheReadArrive();
  await expect(label).toHaveValue('Insurant typed');
  await label.press('Escape');
});
