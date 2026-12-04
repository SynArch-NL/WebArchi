// Writes the frozen drawings again (`test/fixtures/drawn/`, issue #293), after a deliberate
// change to what the notation draws:
//   node packages/notation/test/drawn/freeze-drawings.ts
// It writes every file that `drawings.ts` makes and removes the SVG files that it no longer
// makes. No test run writes them: review the difference of every file (each opens as an image)
// and bring the index (`README.md` beside them) up to date in the same commit.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { drawnFixtures } from './drawings.ts';

const root = fileURLToPath(new URL('../fixtures/drawn/', import.meta.url));
const files = drawnFixtures();

mkdirSync(root, { recursive: true });
const frozen = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.svg'));

let written = 0;
for (const [path, text] of files) {
  const target = `${root}${path}`;
  let before: string | undefined;
  try {
    before = readFileSync(target, 'utf8');
  } catch {
    before = undefined;
  }
  if (before !== text) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    written += 1;
    console.log(`${before === undefined ? 'new    ' : 'changed'} ${path}`);
  }
}
let removed = 0;
for (const path of frozen) {
  if (!files.has(path)) {
    rmSync(`${root}${path}`);
    removed += 1;
    console.log(`removed ${path}`);
  }
}
console.log(
  `${String(files.size)} drawings in ${relative(process.cwd(), root)}: ` +
    `${String(written)} written, ${String(removed)} removed`,
);
