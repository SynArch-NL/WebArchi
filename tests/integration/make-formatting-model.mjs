// Makes the formatted reference model of iteration 13 (workset 11): imports the unformatted base
// (packages/notation/test/fixtures/formatting/formatting-base.archimate) into the app-api of the
// smoke stack, formats every view through the operations that the properties panel sends
// (setFormat and setLabelExpression, as one compound per view), exports the model, writes it as
// formatting.archimate beside the base, and deletes it again. Archi's command line then draws its
// views (tests/gui/fixtures/archi-images/README.md), and `pnpm compare:archi` compares them.
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm make:formatting-model'
//
// WEBARCHI_SMOKE_APP_API_URL points it elsewhere (default http://localhost:3201).

import '../../scripts/lib/require-stack-lock.mjs';

import { readFileSync, writeFileSync } from 'node:fs';

import { withCleanUp } from '../../scripts/lib/smoke-runner.mjs';
import { admin } from './measuring.mjs';

const FOLDER = new URL('../../packages/notation/test/fixtures/formatting/', import.meta.url);
const BASE = new URL('formatting-base.archimate', FOLDER);
const OUTPUT = new URL('formatting.archimate', FOLDER);

const ARIAL_BOLD_11 = '1|Arial|11.0|1|';
const SEGOE_ITALIC_9 = '1|Segoe UI|9.0|2|';
const TIMES_BOLD_ITALIC_12 = '1|Times New Roman|12.0|3|';
const ARIAL_BOLD_10 = '1|Arial|10.0|1|';
const ARIAL_10 = '1|Arial|10.0|0|';

/**
 * The formats of each component, by view: what the Appearance, Label, and Figure tabs set.
 * @type {Record<string, Record<string, Record<string, string | number | boolean>>>}
 */
const FORMATS = {
  'id-view-objects': {
    'o-actor': {
      fillColor: '#ffe4b5',
      font: ARIAL_BOLD_11,
      fontColor: '#00008b',
      textAlignment: 1,
      textPosition: 2,
    },
    'o-role': { fillColor: '#add8e6', gradient: 0 },
    'o-process': { gradient: 1 },
    'o-function': { gradient: 2 },
    'o-service': { gradient: 3, alpha: 120 },
    'o-interface': {
      deriveElementLineColor: false,
      lineColor: '#8b4513',
      lineWidth: 3,
      lineAlpha: 60,
    },
    'o-object': { lineStyle: 1 },
    'o-component': { lineStyle: 2, lineWidth: 2 },
    'o-app-service': { lineStyle: 3 },
    'o-node': { iconColor: '#ff0000', iconVisible: 1 },
    'o-device': { iconVisible: 2 },
    'o-artifact': { textAlignment: 4, textPosition: 1 },
    'o-software': { font: SEGOE_ITALIC_9, fontColor: '#008000' },
    'o-goal': { font: TIMES_BOLD_ITALIC_12 },
    'o-principle': { fillColor: '#ffffff', textPosition: 1 },
    'o-requirement': { fillColor: '#ffcccc', alpha: 60 },
    'n-dog-ear': { fillColor: '#ffffcc', fontColor: '#800080' },
    'n-rectangle': { borderType: 1, textAlignment: 4, textPosition: 2 },
    'n-none': { borderType: 2, font: ARIAL_10 },
    'g-tabbed': { fillColor: '#e0e0ff', gradient: 0 },
    'g-rectangle': { borderType: 1, fillColor: '#f0fff0', textAlignment: 4 },
    'o-location': { figure: 1 },
  },
  'id-view-connections': {
    'k-serving': { lineWidth: 2, lineColor: '#ff0000' },
    'k-triggering': { font: ARIAL_BOLD_10, fontColor: '#0000ff' },
    'k-flow': { textPosition: 0 },
    'k-access': { textPosition: 2 },
    // No label offset (textRelativePosition): Archi 5.5, which drew the first images of this model,
    // had none, and the model has stayed as it was.
    'k-assignment': { nameVisible: false },
    'k-realization': { lineWidth: 3, lineColor: '#808080' },
    'k-junction': { hideJunctionArrows: true },
    // A plain connection's line and arrows: dashed with a filled head; dotted with hollow arrows
    // at both ends; solid with line arrows at both ends.
    'k-plain-dashed': { connectionStyle: 2 | 1 },
    'k-plain-dotted': { connectionStyle: 4 | 16 | 32 },
    'k-plain-lines': { connectionStyle: 64 | 128, lineColor: '#0000ff' },
  },
  'id-view-figures': {
    'f-actor': { figure: 1 },
    'f-process': { figure: 1 },
    'f-function': { figure: 1 },
    'f-node': { figure: 1 },
    'f-goal': { figure: 1 },
    'f-location': { figure: 1, fillColor: '#ffd7d7' },
  },
};

/**
 * The label expressions of components (the Label tab), by view.
 * @type {Record<string, Record<string, string>>}
 */
const EXPRESSIONS = {
  'id-view-labels': {
    'l-actor': '${name}\n(${type})',
    'l-component': '${type}: ${name}',
    'l-labelled': '${name} (${type})',
    'l-group': '${name} of ${viewpoint}',
  },
};

/** @param {string} modelId */
async function formatModel(modelId) {
  for (const viewId of new Set([...Object.keys(FORMATS), ...Object.keys(EXPRESSIONS)])) {
    /** @type {{ json: { versions: Record<string, unknown> } }} */
    const { json: view } = await admin.read(`/api/models/${modelId}/views/${viewId}`);
    const operations = [
      ...Object.entries(FORMATS[viewId] ?? {}).map(([id, formats]) => ({
        type: 'setFormat',
        target: { kind: 'component', id },
        formats,
        expected: view.versions[id],
      })),
      ...Object.entries(EXPRESSIONS[viewId] ?? {}).map(([id, expression]) => ({
        type: 'setLabelExpression',
        target: { kind: 'component', id },
        expression,
        expected: view.versions[id],
      })),
    ];
    await admin.operate(modelId, { type: 'compound', operations }, { what: `view ${viewId}` });
    console.log(`formatted view ${viewId}: ${String(operations.length)} operations`);
  }
  const { bytes } = await admin.read(`/api/models/${modelId}/export`);
  writeFileSync(OUTPUT, bytes);
  console.log(`wrote ${OUTPUT.pathname}`);
}

const { json: imported } = await admin.importFile(readFileSync(BASE), 'formatting.archimate');
console.log(`imported the base as ${imported.id}`);
await withCleanUp(
  () => formatModel(imported.id),
  () => admin.deleteModel(imported.id),
);
