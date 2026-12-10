// The measurement of opening a view of 500 objects in the workbench (development plan, iteration 8:
// "A view with 500 objects opens within the budget"; docs/testing.md):
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:view'
//
// The view is generated: 20 groups that each hold 24 business processes in four rows, with 599
// relationships between neighbours in a row, between rows, and between groups, as the synthetic
// view of the engine measurement of iteration 6 (`view-of-500.ts`). The model is imported into the
// smoke stack once. Each run opens the workbench on the model in a fresh page, waits until it has
// read what it shows first, then opens the view by its link, and times:
// - the whole opening, from the link until every object is drawn and the browser has painted;
// - the read of the view, from the browser's resource timing of its request;
// - building the scene and drawing it, from the workbench's own timings (`webarchi:scene`,
//   `webarchi:draw`).
// The medians of five runs go to test-results/measurements/view-open.json; the test fails when the
// median of the whole opening is above the budget.

import { mkdirSync, writeFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { quietOf } from '../support.ts';
import { VIEW_OF_500 as VIEW, generatedViewModelId } from './view-of-500.ts';

const RUNS = 5;
/** The budget of opening a view of 500 objects in the workbench (development agreements §9). */
const BUDGET_MS = 2000;

interface Run {
  readonly total: number;
  readonly read: number;
  readonly scene: number;
  readonly draw: number;
  readonly objects: number;
  readonly connections: number;
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};

test('a view of 500 objects opens within its budget', async ({ browser, request }) => {
  test.setTimeout(300_000);
  const id = await generatedViewModelId(request);
  const runs: Run[] = [];
  for (let run = 0; run < RUNS; run++) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const settled = quietOf(page);
    await page.goto(`/#/models/${id}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'A view of 500 objects' }),
    ).toBeVisible();
    // The workbench has read what it shows first, so that only the view is measured.
    await settled();
    // From the link until every object is drawn and the next frame is painted.
    const result = await page.evaluate(
      async ({ view, path }) => {
        const start = performance.now();
        window.location.hash = path;
        const drawn = () =>
          document.querySelectorAll(`[data-view="${view}"] > div > svg > g > g:first-child > g`)
            .length;
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            reject(new Error(`only ${String(drawn())} objects drawn`));
          }, 60_000);
          const check = () => {
            if (drawn() >= 500) {
              window.clearTimeout(timeout);
              // The frame in which the objects show.
              requestAnimationFrame(() => {
                resolve();
              });
            } else {
              requestAnimationFrame(check);
            }
          };
          check();
        });
        const total = performance.now() - start;
        const timing = (name: string) =>
          performance.getEntriesByName(name).reduce((sum, entry) => sum + entry.duration, 0);
        const reads = performance
          .getEntriesByType('resource')
          .filter((entry) => entry.name.includes(`/views/${encodeURIComponent(view)}`));
        return {
          total,
          read: reads.reduce((sum, entry) => sum + entry.duration, 0),
          scene: timing('webarchi:scene'),
          draw: timing('webarchi:draw'),
          objects: drawn(),
          connections: document.querySelectorAll(
            `[data-view="${view}"] > div > svg > g > g:nth-child(2) > *`,
          ).length,
        };
      },
      { view: VIEW, path: `#/models/${id}/views/${VIEW}` },
    );
    runs.push(result);
    await page.close();
  }
  const summary = {
    view: { objects: runs[0]?.objects, connections: runs[0]?.connections },
    budgetMs: BUDGET_MS,
    runs,
    median: {
      total: median(runs.map((run) => run.total)),
      read: median(runs.map((run) => run.read)),
      scene: median(runs.map((run) => run.scene)),
      draw: median(runs.map((run) => run.draw)),
    },
  };
  mkdirSync('../../test-results/measurements', { recursive: true });
  writeFileSync(
    '../../test-results/measurements/view-open.json',
    `${JSON.stringify(summary, null, 2)}\n`,
  );
  console.log(JSON.stringify(summary.median));
  expect(runs[0]?.objects).toBe(500);
  expect(summary.median.total).toBeLessThanOrEqual(BUDGET_MS);
});
