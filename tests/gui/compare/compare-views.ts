// Compares every view of the reference models with the image that Archi drew of it (#388), in
// Playwright's Chromium and without a stack: the view comes from the app-api's own reader
// (scripts/lib/reference-views.mjs), and the page draws it with the notation, the text measure, and
// the PNG export of the web (page.ts). Scripts read the views and call this, as the scripts are
// already type-checked with the app-api's source: in the project of the GUI tests it would cost
// the lint some hundreds of megabytes.
//
// The text is drawn in the fonts that Archi's images were drawn in (fonts.ts), and a text that is
// drawn in another ends the comparison.
//
// Of a view outside its tolerance it keeps three images: ours, Archi's, and Archi's in grey with the
// differing pixels in red. It keeps nothing of the others, so that a run of CI that fails can keep the
// whole folder (.github/workflows/ci.yml).

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium, type CDPSession, type Page } from '@playwright/test';
import { build } from 'vite';

import { browserEnvironment, wrongFont } from './fonts.ts';
import { failureOf, shareOf, type NamedComparison, type Tolerances } from './tolerances.ts';
import type { Comparison, PageFunctions, ReferenceView } from './types.ts';

const IMAGES = new URL('../fixtures/archi-images/', import.meta.url);
/** The images of the views outside their tolerance: `<model>/<view ID>.<ours, archi, or diff>.png`. */
const OUTPUT = new URL('../../../test-results/archi-images/', import.meta.url);
/** The report on every view. */
const REPORT = new URL('../../../test-results/archi-images.md', import.meta.url);
/** Where to look, for a developer and for the reader of a failed run of CI. */
export const WHERE_THE_IMAGES_ARE =
  'The images of the views named (ours, Archi\'s, and the difference in red) are in test-results/archi-images/, which a run of CI keeps as its artifact "archi-comparison"';

/** What page.ts exports, under the name that its bundle gives it in the page. */
declare const webarchiComparison: PageFunctions;

/** The module page.ts with all that it imports, as one script for the page. */
async function pageScript(): Promise<string> {
  const built = await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('page.ts', import.meta.url)),
        formats: ['iife'],
        name: 'webarchiComparison',
      },
    },
  });
  const [output] = Array.isArray(built) ? built : [];
  const [chunk] = output?.output ?? [];
  if (chunk?.type !== 'chunk') {
    throw new Error('The script of the page is not built');
  }
  return chunk.code;
}

/** Fails when a text of the view is drawn in another font than the one that stands in for its own. */
async function checkFonts(page: Page, browser: CDPSession, view: ReferenceView): Promise<void> {
  const texts = await page.evaluate((shown) => webarchiComparison.showView(shown), view);
  const { root } = await browser.send('DOM.getDocument', { depth: 0 });
  const { nodeIds } = await browser.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: 'text',
  });
  for (const [index, text] of texts.entries()) {
    // No node has the ID 0, so the browser refuses a text that it did not find.
    const nodeId = nodeIds[index] ?? 0;
    const { fonts } = await browser.send('CSS.getPlatformFontsForNode', { nodeId });
    const wrong = wrongFont(
      text,
      fonts.map(({ familyName }) => familyName),
    );
    if (wrong !== undefined) {
      throw new Error(
        `${view.key}: ${wrong}. The browser has to use the fonts of tests/gui/compare/fonts.conf, which it does on Linux only.`,
      );
    }
  }
}

/**
 * Compares each view with Archi's image of it, and writes the report, and the images of every view
 * that is outside its tolerance.
 */
export async function compareViews(
  views: AsyncIterable<ReferenceView>,
  tolerances: Tolerances,
): Promise<NamedComparison[]> {
  const script = await pageScript();
  rmSync(OUTPUT, { recursive: true, force: true });
  const comparisons: NamedComparison[] = [];
  const browser = await chromium.launch({ env: browserEnvironment(process.env) });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: script });
    const devTools = await page.context().newCDPSession(page);
    await devTools.send('DOM.enable');
    await devTools.send('CSS.enable');
    for await (const view of views) {
      await checkFonts(page, devTools, view);
      const archiPng = readFileSync(new URL(`${view.key}.png`, IMAGES), 'base64');
      const { oursPng, differencePng, ...compared } = await page.evaluate(
        ([shown, archi]) => webarchiComparison.compareView(shown, archi),
        [view, archiPng] as const,
      );
      const comparison = { key: view.key, name: view.name, ...compared };
      comparisons.push(comparison);
      if (failureOf(comparison, tolerances) !== undefined) {
        const images = { ours: oursPng, archi: archiPng, diff: differencePng };
        for (const [kind, png] of Object.entries(images)) {
          const file = new URL(`${view.key}.${kind}.png`, OUTPUT);
          mkdirSync(new URL('.', file), { recursive: true });
          writeFileSync(file, png, 'base64');
        }
      }
    }
  } finally {
    await browser.close();
  }
  mkdirSync(new URL('.', REPORT), { recursive: true });
  writeFileSync(REPORT, reportOf(comparisons));
  return comparisons;
}

function reportOf(comparisons: readonly NamedComparison[]): string {
  const size = ({ width, height }: Comparison['ours']) => `${String(width)} × ${String(height)}`;
  return [
    "# The comparison with Archi's images",
    '',
    '| Image | View | Archi | Ours | Differing pixels | Share of the drawing |',
    '| --- | --- | --- | --- | ---: | ---: |',
    ...comparisons.map(
      (row) =>
        `| \`${row.key}\` | ${row.name} | ${size(row.archi)} | ${size(row.ours)} | ${String(row.differing)} | ${shareOf(row)} |`,
    ),
    '',
  ].join('\n');
}
