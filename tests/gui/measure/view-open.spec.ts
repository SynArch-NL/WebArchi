// The measurement of opening a view of 500 objects in the workbench (development plan, iteration 8:
// "A view with 500 objects opens within the budget"; docs/testing.md):
//
//   pnpm stack:test:up && pnpm measure:view
//
// The view is generated: 20 groups that each hold 24 business processes in four rows, with 599
// relationships between neighbours in a row, between rows, and between groups, as the synthetic
// view of the engine measurement of iteration 6. The model is imported into the smoke stack once.
// Each run opens the workbench on the model in a fresh page, waits until it has read what it shows
// first, then opens the view by its link, and times:
// - the whole opening, from the link until every object is drawn and the browser has painted;
// - the read of the view, from the browser's resource timing of its request;
// - building the scene and drawing it, from the workbench's own timings (`webarchi:scene`,
//   `webarchi:draw`).
// The medians of five runs go to test-results/measurements/view-open.json; the test fails when the
// median of the whole opening is above the budget.

import { mkdirSync, writeFileSync } from 'node:fs';

import { expect, test, type Browser } from '@playwright/test';
import { MUTATION_HEADERS } from '../auth.ts';

const FILE = 'view-of-500-objects.archimate';
const VIEW = 'id-view-500';
const RUNS = 5;
/** The budget of opening a view of 500 objects in the workbench (development agreements §9). */
const BUDGET_MS = 2000;

/** The model, as Archi saves one: business processes, their relationships, and the view. */
function generatedModel(groups = 20, rows = 4, columns = 6): string {
  const elements: string[] = [];
  const relationships: string[] = [];
  const targets = new Map<string, string[]>();
  const connect = (type: string, id: string, source: string, target: string) => {
    relationships.push(
      `    <element xsi:type="archimate:${type}" id="r-${id}" source="c-${source}" target="c-${target}"/>`,
    );
    targets.set(target, [...(targets.get(target) ?? []), id]);
    return { id, source, target };
  };
  const connections = new Map<string, { id: string; source: string; target: string }[]>();
  const add = (connection: { id: string; source: string; target: string }) => {
    connections.set(connection.source, [...(connections.get(connection.source) ?? []), connection]);
  };
  const id = (group: number, row: number, column: number) =>
    `e-${String(group)}-${String(row)}-${String(column)}`;
  for (let group = 0; group < groups; group++) {
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const element = id(group, row, column);
        elements.push(
          `    <element xsi:type="archimate:BusinessProcess" name="Business Process ${String(group * 100 + row * 10 + column)}" id="c-${element}"/>`,
        );
        if (column + 1 < columns) {
          add(
            connect('TriggeringRelationship', `h-${element}`, element, id(group, row, column + 1)),
          );
        }
        if (row + 1 < rows && column % 2 === 0) {
          add(connect('FlowRelationship', `v-${element}`, element, id(group, row + 1, column)));
        }
      }
    }
    if (group + 1 < groups) {
      add(
        connect(
          'AssociationRelationship',
          `g-${String(group)}`,
          id(group, 0, 0),
          id(group + 1, 0, 0),
        ),
      );
    }
  }
  const children: string[] = [];
  for (let group = 0; group < groups; group++) {
    const x = (group % 5) * 900 + 20;
    const y = Math.floor(group / 5) * 420 + 20;
    children.push(
      `      <child xsi:type="archimate:Group" id="group-${String(group)}" name="Group ${String(group)}">`,
      `        <bounds x="${String(x)}" y="${String(y)}" width="860" height="400"/>`,
    );
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const element = id(group, row, column);
        const incoming = targets.get(element) ?? [];
        children.push(
          `        <child xsi:type="archimate:DiagramObject" id="${element}"${incoming.length > 0 ? ` targetConnections="${incoming.join(' ')}"` : ''} archimateElement="c-${element}">`,
          `          <bounds x="${String(20 + column * 140)}" y="${String(40 + row * 90)}" width="120" height="55"/>`,
          ...(connections.get(element) ?? []).map(
            (connection) =>
              `          <sourceConnection xsi:type="archimate:Connection" id="${connection.id}" source="${connection.source}" target="${connection.target}" archimateRelationship="r-${connection.id}"/>`,
          ),
          '        </child>',
        );
      }
    }
    children.push('      </child>');
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="A view of 500 objects" id="id-model-500" version="5.0.0">',
    '  <folder name="Strategy" id="id-strategy" type="strategy"/>',
    '  <folder name="Business" id="id-business" type="business">',
    ...elements,
    '  </folder>',
    '  <folder name="Application" id="id-application" type="application"/>',
    '  <folder name="Technology &amp; Physical" id="id-technology" type="technology"/>',
    '  <folder name="Motivation" id="id-motivation" type="motivation"/>',
    '  <folder name="Implementation &amp; Migration" id="id-implementation" type="implementation_migration"/>',
    '  <folder name="Other" id="id-other" type="other"/>',
    '  <folder name="Relations" id="id-relations" type="relations">',
    ...relationships,
    '  </folder>',
    '  <folder name="Views" id="id-views" type="diagrams">',
    `    <element xsi:type="archimate:ArchimateDiagramModel" name="A view of 500 objects" id="${VIEW}">`,
    ...children,
    '    </element>',
    '  </folder>',
    '</archimate:model>',
    '',
  ].join('\n');
}

/** The ID of the stored model, imported first when the smoke stack has none. */
async function modelId(browser: Browser): Promise<string> {
  const page = await browser.newPage();
  try {
    const list = (await (await page.request.get('/api/models')).json()) as {
      items: { id: string; source?: string }[];
    };
    const stored = list.items.find((item) => item.source === FILE);
    if (stored !== undefined) {
      return stored.id;
    }
    const response = await page.request.post(`/api/models/import?fileName=${FILE}`, {
      headers: {
        ...MUTATION_HEADERS,
        'content-type': 'application/octet-stream',
      },
      data: Buffer.from(generatedModel(), 'utf8'),
      timeout: 120_000,
    });
    expect(response.ok(), await response.text()).toBe(true);
    return ((await response.json()) as { id: string }).id;
  } finally {
    await page.close();
  }
}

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

test('a view of 500 objects opens within its budget', async ({ browser }) => {
  test.setTimeout(300_000);
  const id = await modelId(browser);
  const runs: Run[] = [];
  for (let run = 0; run < RUNS; run++) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`/#/models/${id}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'A view of 500 objects' }),
    ).toBeVisible();
    // The workbench has read what it shows first, so that only the view is measured.
    await page.waitForLoadState('networkidle');
    // From the link until every object is drawn and the next frame is painted.
    const result = await page.evaluate(
      async ({ view, path }) => {
        const start = performance.now();
        window.location.hash = path;
        const drawn = () =>
          document.querySelectorAll(`[data-view="${view}"] > svg > g > g:first-child > g`).length;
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
            `[data-view="${view}"] > svg > g > g:nth-child(2) > *`,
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
