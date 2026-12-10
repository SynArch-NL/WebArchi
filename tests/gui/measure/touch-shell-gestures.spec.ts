// The measurement of Modern UI's gestures on the view of 500 objects, with the CPU slowed down four
// times, against the budget of a frame (touch shell plan, section 2.13; #255):
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:touch'
//
// It runs in the touch projects of a tablet and a phone (`playwright.config.ts`). Each gesture runs
// on the generated view of 500 objects (`view-of-500.ts`), opened in Modern UI and fitted to the
// screen, so that all of its objects are drawn:
// - a pinch: two fingers in the middle spread from 80 to 320 px apart and come back; since #267 the
//   engine shows its view by a CSS transform of its element around the drawing, which counts as a
//   change;
// - a move of the view: one finger in the middle, not on a selected object, goes 120 px to each side
//   and back, twice;
// - a drag: one finger on a selected business process in the middle of the view goes 40 px to each
//   side and back, twice, and is cancelled, so that nothing is stored. The view is zoomed in first
//   to the model's own size (scale 1) on every device, as a user would to take an object of 120 by
//   55: at the fitted scale it is a few pixels wide, and a tap takes a connection beside it, whose
//   touch target is wider.
// A gesture is 120 moves of Chromium's touch input, one every 1/60 s, as a finger on a screen of
// 60 Hz: each is sent at its time, without waiting for the page to take the one before, so that
// Chromium takes the moves that wait together, as it does a finger's. Only the moves are measured:
// the press before them and the lift after them are not.
//
// The CPU is slowed down four times (`Emulation.setCPUThrottlingRate`) while the gestures run, not
// while the view opens. Chromium's trace of the page's main thread gives every frame of a gesture
// (`ProxyMain::BeginMainFrame`, the rendering: the moves, the animation frame, style, layout, and
// paint) and every task (`ThreadControllerImpl::RunTask`). A frame's work is its own task and the
// tasks before it since the frame before, such as React's renders: the time on the main thread per
// frame, which the budget of a frame (16 ms) holds. Beside it, from the same trace: the frame's own
// task, and within it the engine's work (`webarchi:moves`, the forced layouts in it included), the
// style and layout, and the paint.
//
// Options: MEASURE_CPU_SLOWDOWN sets the slowdown (4 by default, 1 for none); MEASURE_GROUPS the
// generated view's groups, of 25 objects each (20, the view of 500 objects, by default; #271);
// MEASURE_GESTURES the gestures, separated by commas (pinch, move, drag; all by default);
// MEASURE_LABEL names the run. Each project writes its results to
// test-results/measurements/touch-gestures-<project>[-<objects>-objects][-<label>].json. The
// measurement reports and fails only when a gesture did not do what it should; the budget is
// weighed in docs/measurements/.

import { mkdirSync, writeFileSync } from 'node:fs';

import { expect, test, type CDPSession, type Page } from '@playwright/test';

import { boxOf, quietOf, viewCanvas } from '../support.ts';
import { REST_MS, touch } from '../touch.ts';
import { VIEW_OF_500, generatedViewModelId, objectsOf } from './view-of-500.ts';

const OUT = '../../test-results/measurements';
const LABEL = process.env.MEASURE_LABEL;
const SLOWDOWN = slowdownOf(process.env.MEASURE_CPU_SLOWDOWN);
/** The groups of the generated view, of 25 objects each: 20, the view of 500 objects, by default. */
const GROUPS = groupsOf(process.env.MEASURE_GROUPS);
const OBJECTS = objectsOf(GROUPS);
/** The gestures to measure, all three by default. */
const GESTURES = gesturesOf(process.env.MEASURE_GESTURES);
/** The moves of a gesture, and how many times each gesture runs, each in a page of its own. */
const STEPS = 120;
const RUNS = 3;
/** A finger's moves on a screen of 60 Hz. */
const MOVE_EVERY_MS = 1000 / 60;
/** The budget of a frame (touch shell plan, section 2.13). */
const BUDGET_MS = 16;
/**
 * A business process in the middle of the view, and its name in the action bar: the second row's
 * third, in the group of the middle row of groups (five to a row), the third of its row.
 */
const MIDDLE_GROUP = Math.min(GROUPS - 1, Math.floor((Math.ceil(GROUPS / 5) - 1) / 2) * 5 + 2);
const OBJECT = `e-${String(MIDDLE_GROUP)}-1-2`;
const OBJECT_NAME = `Business Process ${String(MIDDLE_GROUP * 100 + 12)}`;
/** The scale at which the drag takes its object, on every device: the model's own size. */
const DRAG_SCALE = 1;
/** MOVES_MEASURE of @webarchi/diagram, which this package does not depend on. */
const MOVES = 'webarchi:moves';
const START = 'webarchi:gesture-start';
const END = 'webarchi:gesture-end';
/**
 * As few categories as the frames, the tasks, the phases of the rendering (`benchmark`), and the
 * engine's measures need, so that the trace costs the page little.
 */
const CATEGORIES = ['toplevel', 'cc', 'benchmark', 'blink.user_timing'];
/** The phases of a frame's rendering in Chromium's trace. */
const STYLE_AND_LAYOUT = 'LocalFrameView::RunStyleAndLayoutLifecyclePhases';
const PAINT = 'LocalFrameView::RunPaintLifecyclePhase';

/** How many times the CPU is slowed down: a number of 1 or more, 4 when none is given. */
function slowdownOf(value: string | undefined): number {
  if (value === undefined || value === '') {
    return 4;
  }
  const rate = Number(value);
  if (!Number.isFinite(rate) || rate < 1) {
    throw new Error(`MEASURE_CPU_SLOWDOWN is a number of 1 or more, not "${value}"`);
  }
  return rate;
}

/** The groups of the generated view: a whole number of 1 or more, 20 when none is given. */
function groupsOf(value: string | undefined): number {
  if (value === undefined || value === '') {
    return 20;
  }
  const groups = Number(value);
  if (!Number.isInteger(groups) || groups < 1) {
    throw new Error(`MEASURE_GROUPS is a whole number of 1 or more, not "${value}"`);
  }
  return groups;
}

/** The gestures to measure, separated by commas: `pinch`, `move`, and `drag`. */
function gesturesOf(value: string | undefined): readonly Gesture[] {
  const all: readonly Gesture[] = ['pinch', 'move', 'drag'];
  if (value === undefined || value === '') {
    return all;
  }
  const asked = value.split(',').map((each) => each.trim());
  const unknown = asked.filter((each) => !all.includes(each as Gesture));
  if (unknown.length > 0) {
    throw new Error(`MEASURE_GESTURES names pinch, move, or drag, not "${value}"`);
  }
  return all.filter((each) => asked.includes(each));
}

/** The time on the main thread per frame, and where it went. */
interface Frames {
  /** The frame's own task and the tasks before it since the frame before. */
  readonly work: number[];
  /** The frame's own task. */
  readonly render: number[];
  /** The engine's work in the frame (`webarchi:moves`), forced layouts within it included. */
  readonly engine: number[];
  readonly styleAndLayout: number[];
  readonly paint: number[];
}

interface TraceEvent {
  readonly name: string;
  readonly cat: string;
  readonly ph: string;
  /** Microseconds. */
  readonly ts: number;
  readonly dur?: number;
  readonly pid: number;
  readonly tid: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

type Gesture = 'pinch' | 'move' | 'drag';

/** A swing to each side and back at a share of the gesture, for that many cycles: 0, 1, 0, -1, 0. */
const swing = (share: number, cycles: number) => Math.sin(2 * Math.PI * cycles * share);
/** A spread and back at a share of the gesture: 0, 1, 0. */
const spread = (share: number) => (1 - Math.cos(2 * Math.PI * share)) / 2;

const quantiles = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (quantile: number) =>
    Math.round(
      (sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))] ?? Number.NaN) *
        100,
    ) / 100;
  return { p50: at(0.5), p95: at(0.95), max: at(1) };
};

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Two frames: the one that takes what came before, and the next. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

/** The scale of the view, from its root's transform, which the view's moves and zoom set. */
const scaleOf = async (page: Page) => {
  const transform =
    (await viewCanvas(page, VIEW_OF_500).locator(':scope > g').first().getAttribute('transform')) ??
    '';
  return Number(/scale\(([^)]+)\)/.exec(transform)?.[1] ?? '1');
};

/** The middle of the drag's object on the screen. */
const middleOfObject = async (page: Page) => {
  const box = await boxOf(viewCanvas(page, VIEW_OF_500).locator(`g[data-id="${OBJECT}"]`));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Opens the view in Modern UI, fitted to the screen, once every object is drawn and it is still. */
async function openView(page: Page, modelId: string): Promise<void> {
  // The suite's storage state remembers the classic shell.
  await page.addInitScript(() => {
    window.localStorage.setItem('webarchi.shell', 'touch');
  });
  const settled = quietOf(page);
  await page.goto(`/#/models/${encodeURIComponent(modelId)}/views/${VIEW_OF_500}`);
  // The groups and their business processes: 20 and 480 in the view of 500 objects.
  const objects = viewCanvas(page, VIEW_OF_500).locator(':scope > g > g:first-child > g');
  await expect.poll(() => objects.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(OBJECTS);
  await settled();
  await frames(page);
}

/** What a gesture did: the changes of the view's place or scale and of the object's place. */
interface Done {
  readonly viewport: number;
  /** Of those, the views that were set, as the drawing's own transform (#274). */
  readonly sets: number;
  readonly object: number;
  /** From the first move until the page had taken the last. */
  readonly tookMs: number;
}

declare global {
  interface Window {
    webarchiGesture?: { viewport: number; sets: number; object: number };
  }
}

/**
 * Runs one gesture: the fingers pressed, the moves at a finger's pace between two marks of the
 * performance timeline, and the fingers lifted or cancelled. What it did is counted in the page,
 * as the fingers may end where they began.
 */
async function perform(
  page: Page,
  cdp: CDPSession,
  fingersAt: (step: number) => readonly Point[],
  end: 'lift' | 'cancel',
): Promise<Done> {
  const touchPoints = (step: number) =>
    fingersAt(step).map((point, index) => ({ id: index + 1, x: point.x, y: point.y }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPoints(0) });
  await frames(page);
  await page.evaluate(
    ({ start, view, object }) => {
      const svg = document.querySelector(`[data-view="${view}"] > div > svg`);
      const root = svg?.querySelector(':scope > g');
      const node = svg?.querySelector(`g[data-id="${object}"]`);
      if (!svg || !root || !node) {
        throw new Error(`no view ${view} with object ${object}`);
      }
      const seen = { viewport: 0, sets: 0, object: 0 };
      window.webarchiGesture = seen;
      // The view changes by the drawing's own transform, or, during a pinch, by the CSS transform
      // of the diagram's own element around the SVG element until the engine sets it (#267).
      const stage = svg.parentElement;
      if (stage === null) {
        throw new Error(`no element around the view ${view}`);
      }
      let shown = stage.style.transform;
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.target === root) {
            seen.viewport += 1;
            seen.sets += 1;
          } else if (record.target === node) {
            seen.object += 1;
          }
        }
      }).observe(svg, { subtree: true, attributes: true, attributeFilter: ['transform'] });
      new MutationObserver(() => {
        // A view shown, not the transform's end when the engine sets the view.
        if (stage.style.transform !== shown) {
          shown = stage.style.transform;
          if (shown !== '') {
            seen.viewport += 1;
          }
        }
      }).observe(stage, { attributes: true, attributeFilter: ['style'] });
      performance.mark(start);
    },
    { start: START, view: VIEW_OF_500, object: OBJECT },
  );
  const begun = Date.now();
  const sent: Promise<unknown>[] = [];
  for (let step = 1; step <= STEPS; step += 1) {
    const wait = begun + step * MOVE_EVERY_MS - Date.now();
    if (wait > 0) {
      await sleep(wait);
    }
    // At its time, whether the page has taken the move before or not, as a finger moves on.
    sent.push(
      cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchPoints(step) }),
    );
  }
  // The gesture ends once the page has taken its last move and the frame that handles it has come:
  // the engine takes a move in the next animation frame, which it asked for before this one, so
  // the mark falls within that frame and no frame after it counts. When the page had handled the
  // last move already, the one frame that counts after it renders nothing new.
  await Promise.all(sent);
  const tookMs = Date.now() - begun;
  await page.evaluate(
    (mark) =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          performance.mark(mark);
          resolve();
        });
      }),
    END,
  );
  await frames(page);
  const done = await page.evaluate(
    (took) => ({
      viewport: window.webarchiGesture?.viewport ?? 0,
      sets: window.webarchiGesture?.sets ?? 0,
      object: window.webarchiGesture?.object ?? 0,
      tookMs: took,
    }),
    tookMs,
  );
  await sleep(REST_MS);
  await cdp.send(
    'Input.dispatchTouchEvent',
    end === 'lift'
      ? { type: 'touchEnd', touchPoints: [] }
      : { type: 'touchCancel', touchPoints: [] },
  );
  await frames(page);
  return done;
}

/**
 * The frames between the gesture's marks on the page's main thread, from Chromium's trace: each
 * with its work (its own task and the tasks since the frame before) and its rendering.
 */
function framesOf(buffer: Buffer): Frames {
  const parsed = JSON.parse(buffer.toString('utf8')) as
    { traceEvents: TraceEvent[] } | TraceEvent[];
  const events = Array.isArray(parsed) ? parsed : parsed.traceEvents;
  const start = events.find((event) => event.name === START);
  const end = events.find((event) => event.name === END);
  if (start === undefined || end === undefined) {
    throw new Error('the trace holds no marks of the gesture');
  }
  // The marks are made on the page's main thread.
  const onMain = (event: TraceEvent) =>
    event.pid === start.pid && event.tid === start.tid && event.ph === 'X';
  const within = (event: TraceEvent) => event.ts >= start.ts && event.ts <= end.ts;
  const tasks: { from: number; to: number }[] = [];
  for (const event of events
    .filter((each) => onMain(each) && each.name === 'ThreadControllerImpl::RunTask')
    .sort((a, b) => a.ts - b.ts)) {
    const task = { from: event.ts, to: event.ts + (event.dur ?? 0) };
    const last = tasks.at(-1);
    // A task within another, as in a nested loop, is the other's time.
    if (last !== undefined && task.from < last.to) {
      last.to = Math.max(last.to, task.to);
    } else {
      tasks.push(task);
    }
  }
  const rendering = events
    .filter((event) => onMain(event) && event.name === 'ProxyMain::BeginMainFrame' && within(event))
    .sort((a, b) => a.ts - b.ts);
  // The engine's measures: a begin and an end each, one after the other.
  const measures: { from: number; to: number }[] = [];
  let begun: number | undefined;
  for (const event of events
    .filter((each) => each.name === MOVES && each.pid === start.pid && each.tid === start.tid)
    .sort((a, b) => a.ts - b.ts)) {
    if (event.ph === 'b') {
      begun = event.ts;
    } else if (event.ph === 'e' && begun !== undefined) {
      measures.push({ from: begun, to: event.ts });
      begun = undefined;
    }
  }
  // The phases, as the tasks and the measures, go to the frame within whose bounds they begin: the
  // last frame's style, layout, and paint begin after the end mark, which its animation frame made.
  const phase = (name: string) => events.filter((event) => onMain(event) && event.name === name);
  const styleAndLayoutPhases = phase(STYLE_AND_LAYOUT);
  const paintPhases = phase(PAINT);
  const frames: Frames = { work: [], render: [], engine: [], styleAndLayout: [], paint: [] };
  const sum = (spans: readonly { from: number; to: number }[]) =>
    spans.reduce((total, span) => total + span.to - span.from, 0) / 1000;
  const spansOf = (phases: readonly TraceEvent[]) =>
    phases.map((event) => ({ from: event.ts, to: event.ts + (event.dur ?? 0) }));
  let since = start.ts;
  for (const frame of rendering) {
    const frameEnd = frame.ts + (frame.dur ?? 0);
    const inFrame = (span: { from: number }) => span.from > since && span.from <= frameEnd;
    frames.work.push(sum(tasks.filter(inFrame)));
    frames.render.push((frame.dur ?? 0) / 1000);
    frames.engine.push(sum(measures.filter(inFrame)));
    frames.styleAndLayout.push(sum(spansOf(styleAndLayoutPhases).filter(inFrame)));
    frames.paint.push(sum(spansOf(paintPhases).filter(inFrame)));
    since = frameEnd;
  }
  return frames;
}

test('the gestures of Modern UI on a generated view', async ({
  browser,
  page,
  request,
}, testInfo) => {
  test.setTimeout(600_000);
  const modelId = await generatedViewModelId(request, GROUPS);
  const results: Record<string, unknown> = {};
  for (const gesture of GESTURES) {
    const all: Frames = { work: [], render: [], engine: [], styleAndLayout: [], paint: [] };
    const runs: unknown[] = [];
    for (let run = 0; run < RUNS; run++) {
      // A page of its own for every run, so that no earlier view stays open beside it.
      const tab = await page.context().newPage();
      await openView(tab, modelId);
      const canvas = await boxOf(viewCanvas(tab, VIEW_OF_500));
      const centre = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
      let fingersAt: (step: number) => readonly Point[];
      if (gesture === 'pinch') {
        fingersAt = (step) => {
          const half = 40 + 120 * spread(step / STEPS);
          return [
            { x: centre.x - half, y: centre.y },
            { x: centre.x + half, y: centre.y },
          ];
        };
      } else if (gesture === 'move') {
        fingersAt = (step) => [{ x: centre.x + 120 * swing(step / STEPS, 2), y: centre.y }];
      } else {
        // Zoomed in around the object to the model's own size, at the CPU's own speed: a pinch
        // multiplies the scale by the ratio of its fingers' distances, at most four times each.
        for (let pinch = 0; pinch < 4; pinch++) {
          const ratio = Math.min(4, DRAG_SCALE / (await scaleOf(tab)));
          if (Math.abs(ratio - 1) < 0.01) {
            break;
          }
          const at = await middleOfObject(tab);
          await touch(tab, [
            { from: { x: at.x - 30, y: at.y }, to: { x: at.x - 30 * ratio, y: at.y } },
            { from: { x: at.x + 30, y: at.y }, to: { x: at.x + 30 * ratio, y: at.y } },
          ]);
          await frames(tab);
        }
        expect(await scaleOf(tab)).toBeCloseTo(DRAG_SCALE, 1);
        await viewCanvas(tab, VIEW_OF_500).locator(`g[data-id="${OBJECT}"]`).tap();
        await expect(tab.getByRole('toolbar', { name: `Actions of ${OBJECT_NAME}` })).toBeVisible();
        await frames(tab);
        const from = await middleOfObject(tab);
        fingersAt = (step) => [{ x: from.x + 40 * swing(step / STEPS, 2), y: from.y }];
      }
      const scale = await scaleOf(tab);
      const cdp = await tab.context().newCDPSession(tab);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
      await browser.startTracing(tab, { categories: CATEGORIES });
      let done: Done | undefined;
      let traced: Frames | undefined;
      try {
        done = await perform(tab, cdp, fingersAt, gesture === 'drag' ? 'cancel' : 'lift');
      } finally {
        const trace = await browser.stopTracing();
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        if (done !== undefined) {
          traced = framesOf(trace);
          for (const key of Object.keys(all) as (keyof Frames)[]) {
            all[key].push(...traced[key]);
          }
          runs.push({
            scale: Math.round(scale * 1000) / 1000,
            tookMs: done.tookMs,
            frames: traced.work.length,
            changes: gesture === 'drag' ? done.object : done.viewport,
            // The views set during the gesture: a pinch shown by the transform catches up so.
            sets: done.sets,
            workMs: quantiles(traced.work),
          });
        }
      }
      // Every run has frames of its own.
      expect(
        traced?.work.length ?? 0,
        `no frames in run ${String(run)} of the ${gesture}`,
      ).toBeGreaterThan(0);
      // The gesture did what it should: a drag moved its object, the others the view.
      expect(
        gesture === 'drag' ? done.object : done.viewport,
        `the ${gesture} changed nothing`,
      ).toBeGreaterThan(0);
      if (gesture === 'drag') {
        expect(done.viewport, 'the drag moved the view').toBe(0);
      }
      await cdp.detach();
      await tab.close();
    }
    expect(all.work.length, `no frames of the ${gesture}`).toBeGreaterThan(0);
    results[gesture] = {
      frames: all.work.length,
      // The time on the main thread per frame: the frame's own task and the tasks before it.
      workMs: quantiles(all.work),
      overBudget: all.work.filter((value) => value > BUDGET_MS).length,
      // The frame's own task: the moves, the animation frame, style, layout, and paint.
      renderMs: quantiles(all.render),
      // Within it: the engine's work in the animation frame (`webarchi:moves`), and the phases of
      // the rendering after it.
      engineMs: quantiles(all.engine),
      styleAndLayoutMs: quantiles(all.styleAndLayout),
      paintMs: quantiles(all.paint),
      runs,
    };
  }
  const summary = {
    project: testInfo.project.name,
    viewport: page.viewportSize(),
    objects: OBJECTS,
    cpuSlowdown: SLOWDOWN,
    movesPerGesture: STEPS,
    runsPerGesture: RUNS,
    budgetMs: BUDGET_MS,
    ...results,
  };
  mkdirSync(OUT, { recursive: true });
  const size = GROUPS === 20 ? '' : `-${String(OBJECTS)}-objects`;
  const name = `touch-gestures-${testInfo.project.name}${size}${LABEL === undefined ? '' : `-${LABEL}`}`;
  writeFileSync(`${OUT}/${name}.json`, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(name, JSON.stringify(summary));
});
