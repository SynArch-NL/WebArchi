// The measurement of a drag in a view, from the release until everything is read again, and of
// quick drags in a row (performance plan, workset A1; docs/testing.md):
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:drag'
//
// In the page it samples the place of the dragged object's node every frame, records the pointer's
// presses and releases and every change of the view's SVG (the redraw after a read), counts the
// fetches under way, and takes the requests with their `Server-Timing` from the browser's resource
// timing. A run is settled when no fetch is under way
// and none started for a while. The scenarios, on a copy of Archisurance in its Layered View (37
// objects, 28 connections) after one edit to warm the model up, and on the generated view of 500
// objects (`view-of-500.ts`):
// - S1: one drag of one object, seven times, each until everything is read again;
// - S2: five drags of the same object, 24 px to the right each, with 80, 250, and 600 ms between a
//   release and the next press; every press is where the object was dropped last, as a user aims;
//   the result names the jumps (a change of place outside a drag) and the end;
// - S3: one drag each of four different objects, 150 ms apart;
// - S4: 240 synthetic pointer moves over a pressed object, each with its frame: the engine takes
//   the moves of a frame together (performance plan, E1), so a move's work is the engine's in the
//   frame (`webarchi:moves` in the performance timeline) and the style and layout after it;
// - S5: one drag in the view of 500 objects, and S4 on it. Each run also takes the app's own
//   timings of the edit from the performance timeline (performance plan D6): the engine's update
//   of the last scene it took (`webarchi:update`), and the edit from its hand-over to its answer
//   (`webarchi:edit-answer`) and to the read of the view that shows it (`webarchi:edit-shown`).
// Options: MEASURE_EXTRA_COPIES imports that many more copies of Archisurance first, to bring the
// dataset near the size of an installation; MEASURE_DELAY_MS holds every call of the app-api that
// long before it is sent, as a stand-in for a slower server and a network; MEASURE_LABEL names the
// run. Every scenario writes its result to test-results/measurements/drag-<scenario>[-<label>].json
// as soon as it ends. The measurement reports; the flow of `specs/quick-edits.spec.ts` guards.

import { mkdirSync, writeFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  boxOf,
  deleteModel,
  figure,
  importArchisurance,
  openModel,
  treeRow,
  viewCanvas,
} from '../support.ts';
import { VIEW_OF_500, generatedViewModelId } from './view-of-500.ts';

const LAYERED = '4056';
const OUT = '../../test-results/measurements';
const LABEL = process.env.MEASURE_LABEL;
const EXTRA_COPIES = Number(process.env.MEASURE_EXTRA_COPIES ?? '0');
const DELAY_MS = Number(process.env.MEASURE_DELAY_MS ?? '0');
/** The objects of S3, by the IDs of the file: a label of several lines does not match by text. */
const FOUR_OBJECTS: readonly { readonly id: string; readonly name: string }[] = [
  { id: '4071', name: 'Client' },
  { id: '4072', name: 'Insurant' },
  { id: '4081', name: 'Claims Payment Service' },
  { id: '4080', name: 'Customer Information Service' },
];

interface Resource {
  url: string;
  start: number;
  end: number;
  duration: number;
  protocol: string;
  transfer: number;
  decoded: number;
  serverTiming: { name: string; duration: number; description: string }[];
}

interface Collected {
  /** The place of a watched object when it changed: the time, the object, its transform. */
  samples: [number, string, string][];
  /** The pointer's presses and releases, with their times. */
  pointer: ['down' | 'up', number][];
  /** The times at which the view's SVG changed: a drag's frames, and the redraw after a read. */
  redraws: number[];
  resources: Resource[];
}

declare global {
  interface Window {
    __measure?: {
      pending: number;
      samples: [number, string, string][];
      pointer: ['down' | 'up', number][];
      redraws: number[];
      /** Watches the view's SVG for `redraws`, from `instrument` to `collect`. */
      observer?: MutationObserver;
      /** Grows with every `instrument`; the sampling loop of an earlier one ends. */
      run: number;
      stop: boolean;
    };
  }
}

/**
 * Counts the fetches under way, before the app's client takes `fetch`, and holds every call of the
 * app-api for MEASURE_DELAY_MS when that is set.
 */
async function prepare(page: Page): Promise<void> {
  if (DELAY_MS > 0) {
    await page.route('**/api/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
      await route.continue();
    });
  }
  await page.addInitScript(() => {
    const state: NonNullable<Window['__measure']> = {
      pending: 0,
      samples: [],
      pointer: [],
      redraws: [],
      run: 0,
      stop: true,
    };
    window.__measure = state;
    window.addEventListener(
      'pointerdown',
      () => state.pointer.push(['down', performance.now()]),
      true,
    );
    window.addEventListener('pointerup', () => state.pointer.push(['up', performance.now()]), true);
    const original = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const state = window.__measure;
      if (state !== undefined) {
        state.pending += 1;
      }
      const done = () => {
        if (state !== undefined) {
          state.pending -= 1;
        }
      };
      try {
        const response = await original(...args);
        // The body too: a clone is read to its end.
        void response
          .clone()
          .arrayBuffer()
          .catch(() => undefined)
          .finally(done);
        return response;
      } catch (error) {
        done();
        throw error;
      }
    };
  });
}

/**
 * Starts a scenario: the resource timing cleared, the watched objects sampled every frame, and
 * every change of the view's SVG timed, which is how the redraw after a read is seen.
 */
async function instrument(page: Page, viewId: string, ids: readonly string[]): Promise<void> {
  await page.evaluate(
    ({ view, watched }) => {
      performance.setResourceTimingBufferSize(5000);
      performance.clearResourceTimings();
      const state = window.__measure;
      const svg = document.querySelector(`[data-view="${view}"] > div > svg`);
      if (state === undefined || svg === null) {
        throw new Error(`the page was not prepared, or there is no view ${view}`);
      }
      state.samples = [];
      state.pointer = [];
      state.redraws = [];
      state.observer?.disconnect();
      state.observer = new MutationObserver(() => state.redraws.push(performance.now()));
      state.observer.observe(svg, { subtree: true, childList: true, attributes: true });
      state.stop = false;
      state.run += 1;
      const run = state.run;
      const last = new Map<string, string>();
      const tick = () => {
        if (state.stop || state.run !== run) {
          return;
        }
        const now = performance.now();
        for (const id of watched) {
          const node = document.querySelector(`[data-view="${view}"] g[data-id="${id}"]`);
          const transform = node?.getAttribute('transform') ?? 'none';
          if (last.get(id) !== transform) {
            last.set(id, transform);
            state.samples.push([now, id, transform]);
          }
        }
        requestAnimationFrame(tick);
      };
      tick();
    },
    { view: viewId, watched: ids },
  );
}

/** Waits until no fetch is under way and none started for `quietMs`. */
async function settle(page: Page, quietMs = 1200): Promise<void> {
  let quietSince = Date.now();
  let lastCount = -1;
  for (;;) {
    const { pending, count } = await page.evaluate(() => ({
      pending: window.__measure?.pending ?? 0,
      count: performance.getEntriesByType('resource').length,
    }));
    if (pending > 0 || count !== lastCount) {
      quietSince = Date.now();
      lastCount = count;
    } else if (Date.now() - quietSince >= quietMs) {
      return;
    }
    await page.waitForTimeout(100);
  }
}

/** Ends a scenario: what was sampled, and the requests of the app-api since `instrument`. */
async function collect(page: Page): Promise<Collected> {
  return page.evaluate(() => {
    const state = window.__measure;
    if (state === undefined) {
      throw new Error('the page was not prepared');
    }
    state.stop = true;
    state.observer?.disconnect();
    const resources = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((entry) => entry.name.includes('/api/'))
      .map((entry) => ({
        url: new URL(entry.name).pathname + new URL(entry.name).search,
        start: entry.startTime,
        end: entry.responseEnd,
        duration: entry.duration,
        protocol: entry.nextHopProtocol,
        transfer: entry.transferSize,
        decoded: entry.decodedBodySize,
        serverTiming: entry.serverTiming.map((each) => ({
          name: each.name,
          duration: each.duration,
          description: each.description,
        })),
      }));
    return { samples: state.samples, pointer: state.pointer, redraws: state.redraws, resources };
  });
}

/** A drag with the mouse in six steps, about 115 ms long. */
async function dragBy(
  page: Page,
  from: { x: number; y: number },
  dx: number,
  dy: number,
): Promise<void> {
  const steps = 6;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step++) {
    await page.mouse.move(from.x + (dx * step) / steps, from.y + (dy * step) / steps);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
}

/** The median of the values that are numbers; a run without a value leaves it out. */
const median = (values: readonly number[]) => {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};
const round = (value: number) => Math.round(value);
const xOf = (transform: string) => Number(/translate\(([-\d.]+)/.exec(transform)?.[1]);
/** The transform of an object's node as it is now, without waiting for the node: 'none' when gone. */
const placeOf = (page: Page, viewId: string, id: string) =>
  page.evaluate(
    ({ view, object }) =>
      document
        .querySelector(`[data-view="${view}"] g[data-id="${object}"]`)
        ?.getAttribute('transform') ?? 'none',
    { view: viewId, object: id },
  );
const isOperation = (resource: Resource) => resource.url.endsWith('/operations');
/**
 * When the view was shown again after a read: the first change of its SVG from the read's end on,
 * which is the engine's redraw (its paint follows within a frame); the read's end when none came.
 */
const shownAfter = (data: Collected, read: Resource) =>
  data.redraws.find((at) => at >= read.end) ?? read.end;
/** From a read's answer to the first change of the view's SVG after it, if there was one. */
const drawnAfter = (data: Collected, read: Resource | undefined) => {
  const drawn = read === undefined ? undefined : data.redraws.find((at) => at >= read.end);
  return read === undefined || drawn === undefined ? undefined : round(drawn - read.end);
};
const isViewRead = (resource: Resource) => /\/views\/[^/]+$/.test(resource.url);

/** The shape of a request's path, without the IDs. */
const shape = (url: string) =>
  url
    .replace(/\/models\/[^/?]+/, '/models/:m')
    .replace(/\/views\/[^/?]+/, '/views/:v')
    .replace(/\/concepts\/[^/?]+/, '/concepts/:c')
    .replace(/\/tree\/[^/?]+/, '/tree/:f')
    .replace(/\/tree-path\/[^/?]+/, '/tree-path/:o');

/** What `Server-Timing` says of a request: the HealthyData time and calls, the app-api's total. */
const timingOf = (resource: Resource) => {
  const healthydata = resource.serverTiming.find((each) => each.name === 'healthydata');
  const total = resource.serverTiming.find((each) => each.name === 'total');
  return {
    hdMs: healthydata?.duration,
    calls:
      healthydata === undefined ? undefined : Number(/(\d+)/.exec(healthydata.description)?.[1]),
    totalMs: total?.duration,
  };
};

/**
 * The places of the watched objects by time since the first press, each marked as made by a drag
 * or by a read, and the jumps: the changes outside a drag that move an object.
 */
function timelineOf(data: Collected, names: ReadonlyMap<string, string>) {
  const downs = data.pointer.filter(([kind]) => kind === 'down').map(([, at]) => at);
  const ups = data.pointer.filter(([kind]) => kind === 'up').map(([, at]) => at);
  const firstDown = downs[0] ?? 0;
  const lastUp = ups.at(-1) ?? 0;
  // A release's own render follows the event within a frame.
  const duringDrag = (at: number) =>
    downs.some((down, index) => at >= down && at <= (ups[index] ?? Infinity) + 20);
  const timeline = data.samples.map(([at, id, transform]) => ({
    t: round(at - firstDown),
    object: names.get(id) ?? id,
    x: xOf(transform),
    by: duringDrag(at) ? ('drag' as const) : ('read' as const),
  }));
  const last = new Map<string, number>();
  const jumps = timeline.filter((each) => {
    const previous = last.get(each.object);
    last.set(each.object, each.x);
    return each.by === 'read' && previous !== undefined && previous !== each.x;
  });
  return { timeline, jumps, firstDown, lastUp };
}

/** Writes a scenario's result at once: a failed scenario restarts the worker. */
function record(scenario: string, result: unknown): void {
  mkdirSync(OUT, { recursive: true });
  const name = LABEL === undefined ? scenario : `${scenario}-${LABEL}`;
  writeFileSync(`${OUT}/drag-${name}.json`, `${JSON.stringify(result, null, 2)}\n`);
  console.log(scenario, JSON.stringify(result).slice(0, 2000));
}

/**
 * Synthetic pointer moves over a pressed object, each in a frame of its own: the engine's work in
 * the frame, which takes the move (performance plan, E1), with the style and layout the browser
 * does before it paints; the gesture is cancelled, so nothing is stored.
 */
async function moveCost(page: Page, viewId: string, id: string) {
  return page.evaluate(
    async ({ view, object, measure }) => {
      const svg = document.querySelector(`[data-view="${view}"] > div > svg`);
      const node = svg?.querySelector(`g[data-id="${object}"]`);
      if (!(svg instanceof SVGSVGElement) || !(node instanceof SVGGraphicsElement)) {
        throw new Error(`no object ${object} in view ${view}`);
      }
      const rect = node.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + Math.min(rect.height / 2, 14);
      const event = (type: string, clientX: number, clientY: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 0,
          buttons: 1,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
        });
      // The engine's frame comes first, as it asked for its frame at the move: this one follows it.
      const nextFrame = () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      svg.dispatchEvent(event('pointerdown', x, y));
      const handler: number[] = [];
      const frame: number[] = [];
      const layout: number[] = [];
      const work: number[] = [];
      for (let step = 1; step <= 240; step++) {
        performance.clearMeasures(measure);
        const started = performance.now();
        svg.dispatchEvent(event('pointermove', x + step, y + (step % 24)));
        handler.push(performance.now() - started);
        await nextFrame();
        const timed = performance.getEntriesByName(measure).at(-1);
        if (timed === undefined) {
          throw new Error(`the engine did not time the frame of move ${String(step)} (${measure})`);
        }
        const engine = timed.duration;
        const before = performance.now();
        svg.getBoundingClientRect();
        node.getBBox();
        const laid = performance.now() - before;
        frame.push(engine);
        layout.push(laid);
        work.push(engine + laid);
      }
      svg.dispatchEvent(event('pointercancel', x, y));
      const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
      const at = (values: number[], quantile: number) =>
        Math.round((sorted(values)[Math.floor(values.length * quantile)] ?? 0) * 100) / 100;
      const quantiles = (values: number[]) => ({
        p50: at(values, 0.5),
        p95: at(values, 0.95),
        max: at(values, 0.999),
      });
      return {
        objects: svg.querySelectorAll(':scope > g > g:first-child > g').length,
        connections: svg.querySelectorAll(':scope > g > g:nth-child(2) > *').length,
        // The move's handler, which only takes the move for the frame.
        handlerMs: quantiles(handler),
        // The engine's work in the frame: the scene, and the update of the nodes.
        frameMs: quantiles(frame),
        // The style and layout that the browser does after it, before it paints.
        layoutMs: quantiles(layout),
        // The two together: what a move costs, wherever it runs (the budget of §9).
        workMs: quantiles(work),
      };
    },
    // MOVES_MEASURE of @webarchi/diagram, which this package does not depend on.
    { view: viewId, object: id, measure: 'webarchi:moves' },
  );
}

test.describe('a copy of Archisurance, its Layered View', () => {
  let modelId = '';
  const extra: string[] = [];

  test.beforeAll(async ({ request }) => {
    for (let copy = 0; copy < EXTRA_COPIES; copy++) {
      extra.push(await importArchisurance(request));
    }
  });
  test.afterAll(async ({ request }) => {
    for (const id of extra) {
      await deleteModel(request, id);
    }
  });

  test.beforeEach(async ({ page, request }) => {
    await prepare(page);
    modelId = await importArchisurance(request);
    await openModel(page, modelId);
    await treeRow(page, 'Layered View', 3).dblclick();
    const client = figure(page, LAYERED, 'Client');
    await expect(client).toBeVisible();
    await settle(page);
    // One edit first, and back: the first edit of a model is slower than the ones after it.
    const box = await boxOf(client);
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await dragBy(page, centre, 12, 0);
    await settle(page);
    await dragBy(page, { x: centre.x + 12, y: centre.y }, -12, 0);
    await settle(page);
  });

  test.afterEach(async ({ request }) => {
    await deleteModel(request, modelId);
  });

  test('S1: one drag, until everything is read again', async ({ page }) => {
    const client = figure(page, LAYERED, 'Client');
    const id = (await client.getAttribute('data-id')) ?? '';
    const runs = [];
    for (let run = 0; run < 7; run++) {
      const box = await boxOf(client);
      await instrument(page, LAYERED, [id]);
      await dragBy(
        page,
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        run % 2 === 0 ? 24 : -24,
        0,
      );
      await settle(page);
      const data = await collect(page);
      const up = data.pointer.findLast(([kind]) => kind === 'up')?.[1] ?? Number.NaN;
      const write = data.resources.find(isOperation);
      const reads = data.resources.filter((each) => !isOperation(each));
      const view = reads.filter(isViewRead).at(-1);
      runs.push({
        writeMs: write === undefined ? undefined : round(write.duration),
        write: write === undefined ? undefined : timingOf(write),
        reads: reads.length,
        readList: reads.map((each) => ({
          url: shape(each.url),
          startAfterUp: round(each.start - up),
          ms: round(each.duration),
          ...timingOf(each),
          bytes: each.decoded,
          wire: each.transfer,
          protocol: each.protocol,
        })),
        viewReadMs: view === undefined ? undefined : round(view.duration),
        viewArrivedAfterUp: view === undefined ? undefined : round(view.end - up),
        viewShownAfterUp: view === undefined ? undefined : round(shownAfter(data, view) - up),
        settledAfterUp: round(Math.max(...data.resources.map((each) => each.end)) - up),
      });
    }
    record('s1', {
      summary: {
        writeMs: median(runs.map((run) => run.writeMs ?? Number.NaN)),
        writeHdMs: median(runs.map((run) => run.write?.hdMs ?? Number.NaN)),
        writeCalls: median(runs.map((run) => run.write?.calls ?? Number.NaN)),
        reads: median(runs.map((run) => run.reads)),
        viewReadMs: median(runs.map((run) => run.viewReadMs ?? Number.NaN)),
        viewArrivedAfterUp: median(runs.map((run) => run.viewArrivedAfterUp ?? Number.NaN)),
        viewShownAfterUp: median(runs.map((run) => run.viewShownAfterUp ?? Number.NaN)),
        settledAfterUp: median(runs.map((run) => run.settledAfterUp)),
      },
      runs,
    });
  });

  for (const pause of [80, 250, 600]) {
    test(`S2: five quick drags of one object, ${String(pause)} ms apart`, async ({ page }) => {
      const client = figure(page, LAYERED, 'Client');
      const id = (await client.getAttribute('data-id')) ?? '';
      const box = await boxOf(client);
      const before = (await client.getAttribute('transform')) ?? '';
      await instrument(page, LAYERED, [id]);
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const STEP = 24;
      const drops: string[] = [];
      for (let drag = 0; drag < 5; drag++) {
        // The user presses where the object was dropped last.
        await dragBy(page, { x: centre.x + STEP * drag, y: centre.y }, STEP, 0);
        drops.push(await placeOf(page, LAYERED, id));
        await page.waitForTimeout(pause);
      }
      await settle(page);
      const data = await collect(page);
      const final = (await figure(page, LAYERED, 'Client').getAttribute('transform')) ?? '';
      const { timeline, jumps, firstDown, lastUp } = timelineOf(data, new Map([[id, 'Client']]));
      const writes = data.resources.filter(isOperation);
      const reads = data.resources.filter((each) => !isOperation(each));
      record(`s2-${String(pause)}`, {
        summary: {
          pause,
          drops,
          expectedEndX: xOf(before) + 5 * STEP,
          endX: xOf(final),
          jumps: jumps.length,
          jumpList: jumps,
          gestureMs: round(lastUp - firstDown),
          settledAfterLastUp: round(Math.max(...data.resources.map((each) => each.end)) - lastUp),
          writes: writes.map((each) => ({
            start: round(each.start - firstDown),
            ms: round(each.duration),
            ...timingOf(each),
          })),
          reads: reads.length,
          viewReads: reads.filter(isViewRead).length,
          readList: reads.map((each) => shape(each.url)),
        },
        timeline,
      });
    });
  }

  test('S3: quick drags of four different objects', async ({ page }) => {
    const ids = FOUR_OBJECTS.map((each) => each.id);
    const figures = ids.map((id) => viewCanvas(page, LAYERED).locator(`g[data-id="${id}"]`));
    const boxes = await Promise.all(figures.map((each) => boxOf(each)));
    await instrument(page, LAYERED, ids);
    for (const box of boxes) {
      await dragBy(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 24, 0);
      await page.waitForTimeout(150);
    }
    await settle(page);
    const data = await collect(page);
    const { timeline, jumps, firstDown, lastUp } = timelineOf(
      data,
      new Map(FOUR_OBJECTS.map((each) => [each.id, each.name])),
    );
    const writes = data.resources.filter(isOperation);
    record('s3', {
      summary: {
        jumps: jumps.length,
        jumpList: jumps,
        gestureMs: round(lastUp - firstDown),
        settledAfterLastUp: round(Math.max(...data.resources.map((each) => each.end)) - lastUp),
        writes: writes.map((each) => ({
          start: round(each.start - firstDown),
          ms: round(each.duration),
          ...timingOf(each),
        })),
        reads: data.resources.length - writes.length,
        readList: data.resources
          .filter((each) => !isOperation(each))
          .map((each) => shape(each.url)),
      },
      timeline,
    });
  });

  test('S4: the cost of one pointer move during a drag', async ({ page }) => {
    const id = (await figure(page, LAYERED, 'Client').getAttribute('data-id')) ?? '';
    record('s4', await moveCost(page, LAYERED, id));
  });
});

test('S5: the view of 500 objects: one drag, and the cost of a pointer move', async ({
  page,
  request,
}) => {
  test.setTimeout(300_000);
  const modelId = await generatedViewModelId(request);
  const object = 'e-0-0-0';
  await prepare(page);
  await page.goto(`/#/models/${modelId}/views/${VIEW_OF_500}`);
  const node = viewCanvas(page, VIEW_OF_500).locator(`g[data-id="${object}"]`);
  await expect(node).toBeVisible({ timeout: 60_000 });
  await settle(page);
  const runs = [];
  for (let run = 0; run < 6; run++) {
    const box = await boxOf(node);
    await instrument(page, VIEW_OF_500, [object]);
    await dragBy(
      page,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      run % 2 === 0 ? 12 : -12,
      0,
    );
    await settle(page, 2000);
    const data = await collect(page);
    const up = data.pointer.findLast(([kind]) => kind === 'up')?.[1] ?? Number.NaN;
    const write = data.resources.find(isOperation);
    const view = data.resources.filter(isViewRead).at(-1);
    const { sceneMs, updateMs, editAnswerMs, editShownMs } = await page.evaluate(() => {
      const latest = (name: string) => performance.getEntriesByName(name).at(-1)?.duration;
      const timings = {
        sceneMs: performance
          .getEntriesByName('webarchi:scene')
          .reduce((sum, entry) => sum + entry.duration, 0),
        updateMs: latest('webarchi:update'),
        editAnswerMs: latest('webarchi:edit-answer'),
        editShownMs: latest('webarchi:edit-shown'),
      };
      performance.clearMeasures();
      return timings;
    });
    runs.push({
      writeMs: write === undefined ? undefined : round(write.duration),
      write: write === undefined ? undefined : timingOf(write),
      reads: data.resources.length - 1,
      viewReadMs: view === undefined ? undefined : round(view.duration),
      view: view === undefined ? undefined : timingOf(view),
      viewBytes: view?.decoded,
      viewWire: view?.transfer,
      viewArrivedAfterUp: view === undefined ? undefined : round(view.end - up),
      viewShownAfterUp: view === undefined ? undefined : round(shownAfter(data, view) - up),
      // From the read's answer to the change of the view's SVG: the scene and its update (D1);
      // nothing when the read changed nothing that shows.
      drawnAfterReadMs: drawnAfter(data, view),
      settledAfterUp: round(Math.max(...data.resources.map((each) => each.end)) - up),
      sceneMs: round(sceneMs),
      // The app's own timings (D6): the engine's update of the read, and the edit.
      // Since D1 and D2 the update after a read touches the moved object alone: below a millisecond.
      updateMs: updateMs === undefined ? undefined : Math.round(updateMs * 10) / 10,
      editAnswerMs: editAnswerMs === undefined ? undefined : round(editAnswerMs),
      editShownMs: editShownMs === undefined ? undefined : round(editShownMs),
    });
  }
  // The first run may be the first edit of the model, which is slower.
  const later = runs.slice(1);
  record('s5', {
    summary: {
      writeMs: median(later.map((run) => run.writeMs ?? Number.NaN)),
      viewReadMs: median(later.map((run) => run.viewReadMs ?? Number.NaN)),
      viewArrivedAfterUp: median(later.map((run) => run.viewArrivedAfterUp ?? Number.NaN)),
      viewShownAfterUp: median(later.map((run) => run.viewShownAfterUp ?? Number.NaN)),
      drawnAfterReadMs: median(later.map((run) => run.drawnAfterReadMs ?? Number.NaN)),
      sceneMs: median(later.map((run) => run.sceneMs)),
      updateMs: median(later.map((run) => run.updateMs ?? Number.NaN)),
      editAnswerMs: median(later.map((run) => run.editAnswerMs ?? Number.NaN)),
      editShownMs: median(later.map((run) => run.editShownMs ?? Number.NaN)),
      settledAfterUp: median(later.map((run) => run.settledAfterUp)),
    },
    runs,
    moveCost: await moveCost(page, VIEW_OF_500, object),
  });
});
