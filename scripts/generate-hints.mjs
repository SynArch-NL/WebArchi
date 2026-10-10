// Generates the hints of the web app from the Archi source in archi-master/: the module
// apps/web/src/generated/hints.ts with the title and checked body of every hint page of Archi's
// help plugin (scripts/lib/archi-hints.mjs).
//
//   node scripts/generate-hints.mjs           write the generated module
//   node scripts/generate-hints.mjs --check   fail if it is not current

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import { readHints, renderHintsModule } from './lib/archi-hints.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';

const MODULE_PATH = 'apps/web/src/generated/hints.ts';
const check = process.argv.includes('--check');

const hints = readHints(join(REPO_ROOT, 'archi-master'));
const file = join(REPO_ROOT, MODULE_PATH);
const config = (await resolveConfig(file)) ?? {};
const content = await format(renderHintsModule(hints), { ...config, filepath: file });

if (check) {
  if (!existsSync(file) || readFileSync(file, 'utf8') !== content) {
    console.error(`${MODULE_PATH} is not current with archi-master. Run "pnpm generate:hints".`);
    process.exit(1);
  }
  console.log(`Hints are current: ${String(hints.length)} hints.`);
} else {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`Wrote ${MODULE_PATH}: ${String(hints.length)} hints.`);
}
