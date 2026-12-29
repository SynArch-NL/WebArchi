// Compares every view of the reference models with Archi's image of it, and fails for a view outside
// its tolerance (docs/testing.md, "Pixel comparison with Archi"). It needs Playwright's Chromium, on
// Linux, and no stack.
//
//   pnpm compare:archi

import { compareViews, REPORT_FILE } from '../tests/gui/compare/compare-views.ts';
import { failuresOf, readTolerances, shareOf } from '../tests/gui/compare/tolerances.ts';
import { referenceViews } from './lib/reference-views.mjs';

const comparisons = await compareViews(referenceViews());
for (const row of comparisons) {
  console.log(`${row.key} (${row.name}): ${row.differing} pixels, ${shareOf(row)}`);
}
const failures = failuresOf(comparisons, readTolerances());
for (const failure of failures) {
  console.error(`✖ ${failure}`);
}
console.log(
  `${comparisons.length} views compared with Archi's images, ${failures.length} failures; the images are beside ${REPORT_FILE}`,
);
if (failures.length > 0) {
  console.error(
    'When the change is meant, look at the images of the views named, and record their new tolerances with `pnpm measure:archi`.',
  );
  process.exitCode = 1;
}
