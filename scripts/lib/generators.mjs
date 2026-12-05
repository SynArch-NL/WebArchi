// The generators of the repository, from one list: the `generate:<name>` scripts of package.json
// (#320). `pnpm generate:check` runs each of them with `--check`, so a generator that gets a script
// is checked without a second list to keep.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPO_ROOT } from './healthydata.mjs';

/** The script that checks them all; itself no generator. */
export const CHECK_SCRIPT = 'generate:check';
const GENERATOR_COMMAND = /^node (scripts\/generate-[a-z0-9-]+\.mjs)$/;

/**
 * The generators among the scripts of a package.json, in its order. Throws for a `generate:` script
 * that is not `node scripts/generate-<name>.mjs`: the check could not run it with `--check`.
 * @param {Record<string, string>} scripts
 * @returns {{ name: string, file: string }[]}
 */
export function generatorsOf(scripts) {
  return Object.entries(scripts)
    .filter(([name]) => name.startsWith('generate:') && name !== CHECK_SCRIPT)
    .map(([name, command]) => {
      const file = GENERATOR_COMMAND.exec(command)?.[1];
      if (file === undefined) {
        throw new Error(
          `The script ${name} is "${command}", not "node scripts/generate-<name>.mjs": ` +
            `${CHECK_SCRIPT} cannot check it`,
        );
      }
      return { name, file };
    });
}

/** The generators of this repository. */
export function generators(repoRoot = REPO_ROOT) {
  return generatorsOf(JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).scripts);
}

/**
 * Checks every generator, in order, and stops at the first that fails.
 * @param {{ name: string, file: string }[]} list
 * @param {(file: string) => number} check runs one generator with `--check`; its exit code
 * @returns {{ checked: string[], failed: string | null }}
 */
export function checkGenerators(list, check) {
  /** @type {string[]} */
  const checked = [];
  for (const { name, file } of list) {
    checked.push(name);
    if (check(file) !== 0) {
      return { checked, failed: name };
    }
  }
  return { checked, failed: null };
}
