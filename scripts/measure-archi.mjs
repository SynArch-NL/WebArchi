// Measures again how far every view of the reference models is from Archi's image of it, and records
// that as the tolerances (tests/gui/compare/tolerances.json). Run it only for a change that is
// meant, look at the images of the views whose number changed, and commit the file with the change
// (docs/testing.md, "Pixel comparison with Archi").
//
//   pnpm measure:archi

import { writeFileSync } from 'node:fs';

import { compareViews } from '../tests/gui/compare/compare-views.ts';
import { WHERE_THE_IMAGES_ARE } from '../tests/gui/compare/kept.ts';
import {
  failuresOf,
  readTolerances,
  TOLERANCES_FILE,
  tolerancesOf,
} from '../tests/gui/compare/tolerances.ts';
import { referenceViews } from './lib/reference-views.mjs';

const before = readTolerances();
const comparisons = await compareViews(referenceViews(), before);
const changes = failuresOf(comparisons, before);
for (const change of changes) {
  console.log(change);
}
writeFileSync(TOLERANCES_FILE, `${JSON.stringify(tolerancesOf(comparisons), null, 2)}\n`);
console.log(`Written: ${TOLERANCES_FILE}`);
if (changes.length > 0) {
  console.log(`${WHERE_THE_IMAGES_ARE}.`);
}
