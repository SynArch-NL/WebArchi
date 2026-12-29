// Compares every view of the reference models with the image that Archi drew of it (#388), in
// Playwright's Chromium and without a stack: the view comes from the app-api's own reader
// (scripts/lib/reference-views.mjs), and the page draws it with the notation, the text measure, and
// the PNG export of the web (page.ts). Scripts read the views and call this, as the scripts are
// already type-checked with the app-api's source: in the project of the GUI tests it would cost
// the lint some hundreds of megabytes.
//
// The text is drawn in the fonts that Archi's images were drawn in, whatever the machine has:
// fonts.conf gives the browser the fonts of tests/gui/fixtures/fonts/ and no other, and a text that
// is drawn in another font than its stand-in ends the comparison. Fontconfig is how a browser finds
// its fonts on Linux, so the comparison runs there only.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium, type CDPSession, type Page } from '@playwright/test';
import { build } from 'vite';

import { shareOf, type NamedComparison } from './tolerances.ts';
import type { Comparison, PageFunctions, ReferenceView } from './types.ts';

const IMAGES = new URL('../fixtures/archi-images/', import.meta.url);
/** The report, and per view our image and Archi's with the differing pixels in red. */
const OUTPUT = new URL('../../../test-results/archi-images/', import.meta.url);
export const REPORT_FILE = fileURLToPath(new URL('report.md', OUTPUT));

/** The font that stands in for each font that the reference models name, as fonts.conf gives it. */
const STAND_INS: Readonly<Record<string, string>> = {
  'Segoe UI': 'Selawik',
  Arial: 'Liberation Sans',
  'Times New Roman': 'Liberation Serif',
};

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
  for (const [index, nodeId] of nodeIds.entries()) {
    const { text, font } = texts[index] ?? { text: '', font: '' };
    const { fonts } = await browser.send('CSS.getPlatformFontsForNode', { nodeId });
    const wrong = fonts.find(({ familyName }) => familyName !== STAND_INS[font]);
    if (wrong !== undefined) {
      throw new Error(
        `${view.key}: "${text}" is in ${font}, for which ${STAND_INS[font] ?? 'no font'} stands in, and is drawn in ${wrong.familyName}. The browser has to use the fonts of tests/gui/compare/fonts.conf, which it does on Linux only.`,
      );
    }
  }
}

/** Compares each view with Archi's image of it, and writes the report. */
export async function compareViews(
  views: AsyncIterable<ReferenceView>,
): Promise<NamedComparison[]> {
  const script = await pageScript();
  rmSync(OUTPUT, { recursive: true, force: true });
  const comparisons: NamedComparison[] = [];
  const browser = await chromium.launch({
    env: {
      ...process.env,
      FONTCONFIG_FILE: fileURLToPath(new URL('fonts.conf', import.meta.url)),
    },
  });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: script });
    const devTools = await page.context().newCDPSession(page);
    await devTools.send('DOM.enable');
    await devTools.send('CSS.enable');
    for await (const view of views) {
      await checkFonts(page, devTools, view);
      const archiPng = readFileSync(new URL(`${view.key}.png`, IMAGES)).toString('base64');
      const { oursPng, differencePng, ...compared } = await page.evaluate(
        ([shown, archi]) => webarchiComparison.compareView(shown, archi),
        [view, archiPng] as const,
      );
      comparisons.push({ key: view.key, name: view.name, ...compared });
      const file = (kind: string) => new URL(`${view.key}.${kind}.png`, OUTPUT);
      mkdirSync(new URL('.', file('ours')), { recursive: true });
      writeFileSync(file('ours'), oursPng, 'base64');
      writeFileSync(file('diff'), differencePng, 'base64');
    }
  } finally {
    await browser.close();
  }
  writeFileSync(REPORT_FILE, reportOf(comparisons));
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
