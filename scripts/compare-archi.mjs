// Compares every view of the reference models with Archi's image of it, and fails for a view outside
// its tolerance (docs/testing.md, "Pixel comparison with Archi"). It needs Playwright's Chromium, on
// Linux, and no stack.
//
//   pnpm compare:archi

import { compareViews } from '../tests/gui/compare/compare-views.ts';
import { WHERE_THE_IMAGES_ARE } from '../tests/gui/compare/kept.ts';
import { failuresOf, readTolerances, shareOf } from '../tests/gui/compare/tolerances.ts';
import { referenceViews } from './lib/reference-views.mjs';

const tolerances = readTolerances();
const comparisons = await compareViews(referenceViews(), tolerances);
for (const row of comparisons) {
  console.log(`${row.key} (${row.name}): ${row.differing} pixels, ${shareOf(row)}`);
}
const failures = failuresOf(comparisons, tolerances);
for (const failure of failures) {
  console.error(`✖ ${failure}`);
}
console.log(
  `${comparisons.length} views compared with Archi's images, ${failures.length} failures`,
);
if (failures.length > 0) {
  console.error(
    `${WHERE_THE_IMAGES_ARE}. When the change is meant, look at them, and record the new tolerances with \`pnpm measure:archi\`.`,
  );
  process.exitCode = 1;
}
