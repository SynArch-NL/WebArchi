// The user's secret files of the preview under .cache/ (the DNS credentials of the ACME sidecar,
// the mail credentials of iteration 20c): readable and writable by their owner only, which
// docs/testing.md asks (mode 0600), and parsed as KEY=VALUE lines in which every key comes once,
// so that a placeholder or an old secret further down never silently replaces the real one.

import { statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Refuses a secret file that its group or others may read or write. Windows, where the
 * development checkout lives, has no such modes; the stacks run on Linux.
 */
export function refuseOpenSecretFile(file, { platform = process.platform, stat = statSync } = {}) {
  if (platform === 'win32') {
    return;
  }
  const mode = stat(file).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new Error(
      `${file} has mode ${mode.toString(8).padStart(4, '0')}: it holds a secret and must be readable by its owner only (chmod 600 ${file})`,
    );
  }
}

/** Refuses a key that a KEY=VALUE file has given before. */
export function refuseRepeatedKey(values, key, line, what) {
  if (Object.hasOwn(values, key)) {
    throw new Error(`line ${line} of the ${what} gives ${key} a second time: keep one line for it`);
  }
}

/**
 * The stacks whose secrets scripts/stack.mjs generates once into .cache/ (the preview and, from
 * issue #137, the production stack, and from issue #286 the demo); the smoke stack's are fixed and
 * documented instead.
 */
export const GENERATED_SECRET_STACKS = Object.freeze(['preview', 'production', 'demo']);

/**
 * The file of a generated secret or setting of a stack: `.cache/<stack>-<name>`. Refuses a stack
 * whose secrets are not generated, so that a stack added later gets no file by accident and no
 * fixed smoke value either: the caller returns the smoke stack's own before it asks.
 */
export function stackFile(cacheDir, stackName, name) {
  if (!GENERATED_SECRET_STACKS.includes(stackName)) {
    throw new Error(`The stack "${stackName}" keeps no generated ${name} in .cache/`);
  }
  return join(cacheDir, `${stackName}-${name}`);
}
