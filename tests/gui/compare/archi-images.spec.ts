// The pixel comparison with Archi: every view of Archisurance, the kitchen sink, the fan router's
// model (straight connections between the same ends), and the formatting model (formatted through
// WebArchi's operations, iteration 13), exported as PNG at 100% by the workbench, against the image
// that Archi made of it (fixtures/archi-images, whose README names the version and the fonts). It
// writes a report with the share of differing pixels per view and an image of the differences, and
// fails for a view above the tolerance that the user agreed on 2026-10-11: 10% of its drawing.
// The sketch view is left out of the tolerance until its figures come (iteration 19).
// WEBARCHI_PIXEL_TOLERANCE sets another tolerance for a run.
//
//   pnpm stack:test:up && pnpm compare:archi
//
// The comparison forgives a shift of the whole image by a few pixels, and a pixel that matches a
// neighbour: Archi and the browser each smooth text and edges their own way.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { MUTATION_HEADERS, DEMO_MODEL } from '../support.ts';

const FIXTURES = new URL('../fixtures/archi-images/', import.meta.url);
const OUTPUT = new URL('../../../test-results/archi-images/', import.meta.url);
const KITCHEN_SINK = new URL(
  '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
  import.meta.url,
);
const KITCHEN_SINK_FILE = 'kitchen-sink.saved.archimate';
const FAN_ROUTER = new URL(
  '../../../packages/notation/test/fixtures/fan-router.archimate',
  import.meta.url,
);
const FAN_ROUTER_FILE = 'fan-router.archimate';
const FORMATTING = new URL(
  '../../../packages/notation/test/fixtures/formatting/formatting.archimate',
  import.meta.url,
);
const FORMATTING_FILE = 'formatting.archimate';

/** The share of differing pixels above which a view fails (agreed with the user, 2026-10-11). */
const TOLERANCE =
  process.env.WEBARCHI_PIXEL_TOLERANCE === undefined
    ? 0.1
    : Number(process.env.WEBARCHI_PIXEL_TOLERANCE);

/** The views that the tolerance leaves out: a sketch, whose figures come with iteration 19. */
const WITHOUT_TOLERANCE: ReadonlySet<string> = new Set(['id-view-sketch']);

interface Comparison {
  readonly model: string;
  readonly view: string;
  readonly name: string;
  readonly archi: { readonly width: number; readonly height: number };
  readonly ours: { readonly width: number; readonly height: number };
  /** The shift of our image that matches Archi's best. */
  readonly offset: { readonly x: number; readonly y: number };
  readonly differing: number;
  /** The pixels that are not white in either image. */
  readonly drawn: number;
  readonly share: number;
}

/** The reference models imported by this run, by file name (one worker runs the comparison). */
const imported = new Map<string, string>();

/**
 * The ID of a reference model as its file is now: imported once per run, after the copies that
 * earlier runs left on the smoke stack are deleted, so that a changed fixture (such as the
 * formatting model, made again by `pnpm make:formatting-model`) is never compared as it was.
 */
async function storedId(page: Page, file: URL, fileName: string): Promise<string> {
  const known = imported.get(fileName);
  if (known !== undefined) {
    return known;
  }
  const list = (await (await page.request.get('/api/models')).json()) as {
    items: { id: string; source?: string }[];
  };
  for (const stale of list.items.filter((item) => item.source === fileName)) {
    const deleted = await page.request.delete(`/api/models/${stale.id}`, {
      headers: MUTATION_HEADERS,
      timeout: 120_000,
    });
    expect(deleted.status(), `the delete of an earlier copy of ${fileName}`).toBe(204);
  }
  const response = await page.request.post(`/api/models/import?fileName=${fileName}`, {
    headers: { 'content-type': 'application/octet-stream', ...MUTATION_HEADERS },
    data: readFileSync(file),
    timeout: 120_000,
  });
  expect(response.ok(), await response.text()).toBe(true);
  const id = ((await response.json()) as { id: string }).id;
  imported.set(fileName, id);
  return id;
}

/** Opens a view by its link and exports it as PNG at 100%. */
async function exportedImage(page: Page, modelId: string, viewId: string) {
  await page.goto(`/#/models/${modelId}/views/${encodeURIComponent(viewId)}`);
  const canvas = page.locator(`[data-view="${viewId}"] > div > svg`);
  await expect(canvas).toBeVisible();
  // The tab's title is the view's name once the view is read.
  await expect(page.getByRole('img', { name: 'Reading the view…' })).toHaveCount(0);
  const name = (await page.locator(`[data-view="${viewId}"]`).getAttribute('aria-label')) ?? '';
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('group', { name: 'Export View As Image' })
    .getByRole('button', { name: 'PNG image (100%)' })
    .click();
  const download = await downloading;
  return { name, bytes: readFileSync(await download.path()) };
}

/**
 * Compares two PNG images in a blank page: the best shift of ours within 4 pixels, then the places
 * where a pixel of either image has no pixel of the other at or next to it within a colour
 * difference of 24. Pixels that only one image has count as differing unless they are white. The
 * share is of the drawn pixels: those that are not white in either image.
 */
async function compare(page: Page, archi: Buffer, ours: Buffer) {
  return page.evaluate(
    async ({ archiPng, oursPng }) => {
      const decode = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d');
        if (context === null) {
          throw new Error('No 2D context');
        }
        context.drawImage(bitmap, 0, 0);
        return {
          width: bitmap.width,
          height: bitmap.height,
          data: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
        };
      };
      const a = await decode(archiPng);
      const b = await decode(oursPng);
      const THRESHOLD = 24;
      const RANGE = 4;
      const at = (image: typeof a, x: number, y: number) =>
        x < 0 || y < 0 || x >= image.width || y >= image.height ? -1 : (y * image.width + x) * 4;
      const near = (i: number, j: number) =>
        Math.abs((a.data[i] ?? 0) - (b.data[j] ?? 0)) <= THRESHOLD &&
        Math.abs((a.data[i + 1] ?? 0) - (b.data[j + 1] ?? 0)) <= THRESHOLD &&
        Math.abs((a.data[i + 2] ?? 0) - (b.data[j + 2] ?? 0)) <= THRESHOLD;
      const white = (image: typeof a, i: number) =>
        (image.data[i] ?? 0) > 250 &&
        (image.data[i + 1] ?? 0) > 250 &&
        (image.data[i + 2] ?? 0) > 250;

      // The shift: the fewest differing pixels on a coarse grid.
      let best = { x: 0, y: 0, score: Number.POSITIVE_INFINITY };
      for (let dy = -RANGE; dy <= RANGE; dy += 1) {
        for (let dx = -RANGE; dx <= RANGE; dx += 1) {
          let score = 0;
          for (let y = 0; y < a.height; y += 3) {
            for (let x = 0; x < a.width; x += 3) {
              const i = at(a, x, y);
              const j = at(b, x + dx, y + dy);
              if (j < 0 ? !white(a, i) : !near(i, j)) {
                score += 1;
              }
            }
          }
          if (score < best.score) {
            best = { x: dx, y: dy, score };
          }
        }
      }

      // The differing pixels at that shift, forgiving a neighbour that matches.
      const diff = new OffscreenCanvas(a.width, a.height);
      const diffContext = diff.getContext('2d');
      if (diffContext === null) {
        throw new Error('No 2D context');
      }
      const out = diffContext.createImageData(a.width, a.height);
      /** Whether a pixel of one image has a pixel of the other at or next to its place that matches. */
      const matchedInOurs = (x: number, y: number, i: number) => {
        for (let ny = -1; ny <= 1; ny += 1) {
          for (let nx = -1; nx <= 1; nx += 1) {
            const j = at(b, x + best.x + nx, y + best.y + ny);
            if (j >= 0 && near(i, j)) {
              return true;
            }
          }
        }
        return false;
      };
      const matchedInArchi = (x: number, y: number, j: number) => {
        for (let ny = -1; ny <= 1; ny += 1) {
          for (let nx = -1; nx <= 1; nx += 1) {
            const i = at(a, x + nx, y + ny);
            if (i >= 0 && near(i, j)) {
              return true;
            }
          }
        }
        return false;
      };
      let differing = 0;
      let drawn = 0;
      for (let y = 0; y < a.height; y += 1) {
        for (let x = 0; x < a.width; x += 1) {
          const i = at(a, x, y);
          const j = at(b, x + best.x, y + best.y);
          const differs =
            j < 0 ? !white(a, i) : !matchedInOurs(x, y, i) || !matchedInArchi(x, y, j);
          if (!white(a, i) || (j >= 0 && !white(b, j))) {
            drawn += 1;
          }
          const grey =
            255 -
            Math.round(
              (255 - ((a.data[i] ?? 0) + (a.data[i + 1] ?? 0) + (a.data[i + 2] ?? 0)) / 3) / 4,
            );
          out.data[i] = differs ? 230 : grey;
          out.data[i + 1] = differs ? 0 : grey;
          out.data[i + 2] = differs ? 0 : grey;
          out.data[i + 3] = 255;
          if (differs) {
            differing += 1;
          }
        }
      }
      // What only our image draws, beyond Archi's.
      for (let y = 0; y < b.height; y += 1) {
        for (let x = 0; x < b.width; x += 1) {
          const ax = x - best.x;
          const ay = y - best.y;
          if ((ax < 0 || ay < 0 || ax >= a.width || ay >= a.height) && !white(b, at(b, x, y))) {
            differing += 1;
            drawn += 1;
          }
        }
      }
      diffContext.putImageData(out, 0, 0);
      const blob = await diff.convertToBlob({ type: 'image/png' });
      const buffer = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (const byte of buffer) {
        binary += String.fromCharCode(byte);
      }
      return {
        archi: { width: a.width, height: a.height },
        ours: { width: b.width, height: b.height },
        offset: { x: best.x, y: best.y },
        differing,
        drawn,
        diffPng: btoa(binary),
      };
    },
    { archiPng: archi.toString('base64'), oursPng: ours.toString('base64') },
  );
}

const REFERENCES: readonly { model: string; modelId: (page: Page) => Promise<string> }[] = [
  { model: 'archisurance', modelId: () => Promise.resolve(DEMO_MODEL) },
  { model: 'kitchen-sink', modelId: (page) => storedId(page, KITCHEN_SINK, KITCHEN_SINK_FILE) },
  { model: 'fan-router', modelId: (page) => storedId(page, FAN_ROUTER, FAN_ROUTER_FILE) },
  { model: 'formatting', modelId: (page) => storedId(page, FORMATTING, FORMATTING_FILE) },
];

for (const reference of REFERENCES) {
  const folder = new URL(`${reference.model}/`, FIXTURES);
  const views = readdirSync(folder)
    .filter((file) => file.endsWith('.png'))
    .map((file) => file.slice(0, -'.png'.length))
    .sort();
  test.describe(reference.model, () => {
    for (const view of views) {
      test(view, async ({ page, context }) => {
        const modelId = await reference.modelId(page);
        const ours = await exportedImage(page, modelId, view);
        const archi = readFileSync(new URL(`${view}.png`, folder));
        const blank = await context.newPage();
        const result = await compare(blank, archi, ours.bytes);
        const comparison: Comparison = {
          model: reference.model,
          view,
          name: ours.name,
          archi: result.archi,
          ours: result.ours,
          offset: result.offset,
          differing: result.differing,
          drawn: result.drawn,
          share: result.differing / Math.max(1, result.drawn),
        };
        const out = new URL(`${reference.model}/`, OUTPUT);
        mkdirSync(out, { recursive: true });
        writeFileSync(new URL(`${view}.ours.png`, out), ours.bytes);
        writeFileSync(new URL(`${view}.diff.png`, out), Buffer.from(result.diffPng, 'base64'));
        writeFileSync(new URL(`${view}.json`, out), JSON.stringify(comparison, null, 2));
        if (!WITHOUT_TOLERANCE.has(view)) {
          expect(comparison.share, `${reference.model} ${ours.name}`).toBeLessThanOrEqual(
            TOLERANCE,
          );
        }
      });
    }
  });
}

test.afterAll(() => {
  const rows: Comparison[] = [];
  for (const reference of REFERENCES) {
    const out = new URL(`${reference.model}/`, OUTPUT);
    let files: string[];
    try {
      files = readdirSync(out).filter((file) => file.endsWith('.json'));
    } catch {
      continue;
    }
    for (const file of files) {
      rows.push(JSON.parse(readFileSync(new URL(file, out), 'utf8')) as Comparison);
    }
  }
  const percent = (value: number) => `${(value * 100).toFixed(2)}%`;
  const lines = [
    '# The pixel comparison with Archi',
    '',
    '| Model | View | Archi | Ours | Shift | Differing share of the drawing |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.model} | ${row.name} (\`${row.view}\`) | ${String(row.archi.width)} × ${String(row.archi.height)} | ${String(row.ours.width)} × ${String(row.ours.height)} | ${String(row.offset.x)}, ${String(row.offset.y)} | ${percent(row.share)} |`,
    ),
    '',
  ];
  mkdirSync(OUTPUT, { recursive: true });
  writeFileSync(new URL('report.md', OUTPUT), lines.join('\n'));
});
