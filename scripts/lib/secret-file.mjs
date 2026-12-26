// The secret files of a stack under .cache/, which Git ignores: the user's own of the preview (the
// DNS credentials of the ACME sidecar, the mail credentials of iteration 20c), and the ones that
// scripts/stack.mjs generates once for the preview, the production stack and the demo
// ({@link generatedOnce}). The user's are readable and writable by their owner only, which
// docs/testing.md asks (mode 0600), and parsed as KEY=VALUE lines in which every key comes once,
// so that a placeholder or an old secret further down never silently replaces the real one. A
// generated one belongs to the stack's volumes: it is written at the stack's first start and never
// anew while the volume that depends on it is there (issue #321).

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { inspectVolume } from './demo-reset.mjs';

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

/**
 * What an action that starts nothing passes for a generated secret that it does not have: Compose
 * needs the variable, not its value, and such an action writes no file. `certificate` and the
 * checks before a reset get it for a stack that has neither the file nor the volume; `stop`,
 * `down` and `destroy` get it always, for every variable that their compose file requires, as they
 * read no secret (scripts/lib/stack-secrets.mjs). No start takes it for a secret.
 */
export const UNUSED_SECRET_PLACEHOLDER = 'not-used-by-this-action';

/** The flag of `up` and `update` that writes a lost generated secret anew, deliberately. */
export const NEW_SECRET_FLAG = '--new-secret';

/**
 * The generated secrets that {@link NEW_SECRET_FLAG} may write anew over a stack that is there,
 * as losing them loses no data. The CA's provisioner password is not among them: the CA's volume
 * keeps the one it was initialised with, and a new one would open nothing.
 */
export const RENEWABLE_SECRETS = Object.freeze([
  'session-key',
  'admin-password',
  'postgres-password',
]);

/** The update of a stack as its package script, for a message. */
const UPDATE_COMMANDS = Object.freeze({
  preview: 'pnpm stack:session pnpm stack:preview:update',
  test: 'pnpm stack:session pnpm stack:test:up',
  production: 'pnpm stack:prod:update',
  demo: 'pnpm stack:demo:update',
});

/** The command that updates a stack, or starts the smoke stack anew, which has no update. */
export function updateCommand(stackName) {
  return UPDATE_COMMANDS[stackName];
}

/** The command that writes a lost generated secret of a stack anew: its update with the flag. */
export function newSecretCommand(stackName, name) {
  return `${updateCommand(stackName)} -- ${NEW_SECRET_FLAG} ${name}`;
}

/**
 * The names given with `--new-secret <name>` or `--new-secret=<name>` among the flags, each once.
 * Throws for a flag without a value and for a name that is not in {@link RENEWABLE_SECRETS}.
 * @param {readonly string[]} flags
 * @returns {string[]}
 */
export function newSecretFlags(flags) {
  const names = new Set();
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index];
    let value;
    if (flag === NEW_SECRET_FLAG) {
      value = flags[index + 1];
    } else if (flag?.startsWith(`${NEW_SECRET_FLAG}=`)) {
      value = flag.slice(NEW_SECRET_FLAG.length + 1);
    } else {
      continue;
    }
    if (value === undefined || value === '' || value.startsWith('--')) {
      throw new Error(`${NEW_SECRET_FLAG} needs a name: ${RENEWABLE_SECRETS.join(', ')}`);
    }
    if (!RENEWABLE_SECRETS.includes(value)) {
      throw new Error(
        `${NEW_SECRET_FLAG} ${value}: no generated secret of that name is written anew; ` +
          `the names are ${RENEWABLE_SECRETS.join(', ')}`,
      );
    }
    names.add(value);
  }
  return [...names];
}

/**
 * The value of a generated secret of the preview, the production stack or the demo, from
 * `.cache/<stack>-<name>` (mode 0600). The file is written when it is missing and the Docker volume
 * that depends on it is not there: at the stack's first start, or after a removal of the stack with
 * its volumes. While that volume is there, a missing or empty file is a lost one, and every call
 * stops with a message that names the file and `wayOut`, what to do then (issue #321): a new value
 * written silently would not fit the stack that the volume holds. `stop`, `down` and `destroy` make
 * no call: they read no generated file (scripts/lib/stack-secrets.mjs).
 *
 *   - `volumeOf`: the name of that volume for a stack; `holds`: what it holds, for the message.
 *   - `generate`: the action starts the stack. Another one writes nothing and gets
 *     {@link UNUSED_SECRET_PLACEHOLDER} for a stack that has neither the file nor the volume.
 *   - `renew`: the action was asked to write the lost secret anew ({@link NEW_SECRET_FLAG}). It
 *     replaces a missing or empty file only; a file with a value is refused, not overwritten.
 *   - `volumePresence`: whether a Docker volume is there (`'present'` or `'absent'`); it throws
 *     when Docker cannot say, and the action then stops as well.
 *   - `pending`: a list that takes the write instead of the file: the caller runs it once every
 *     other refusal of its action has passed, so that a stopped action has written nothing
 *     ({@link NEW_SECRET_FLAG} among them). Without it the file is written at once.
 *
 * Docker is asked only when the file is missing or empty. A file with a value is read only when
 * its owner alone may read and write it ({@link refuseOpenSecretFile}): the script writes it so,
 * and a file restored from a copy or written by hand must have that mode too.
 * @param {{ cacheDir: string, stackName: string, name: string,
 *   volumeOf: (stackName: string) => string, holds: string,
 *   wayOut: string, make: () => string, generate?: boolean, renew?: boolean,
 *   volumePresence?: (volume: string) => 'present' | 'absent',
 *   pending?: Array<() => void> }} options
 * @returns {string}
 */
export function generatedOnce({
  cacheDir,
  stackName,
  name,
  volumeOf,
  holds,
  wayOut,
  make,
  generate = true,
  renew = false,
  volumePresence = inspectVolume,
  pending,
}) {
  const file = stackFile(cacheDir, stackName, name);
  const volume = volumeOf(stackName);
  const found = existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
  if (found !== null && found !== '') {
    refuseOpenSecretFile(file);
    if (renew) {
      throw new Error(
        `${file} is there, and ${NEW_SECRET_FLAG} ${name} replaces a lost file only. Run the ` +
          'action without it. The stack has not been changed.',
      );
    }
    return found;
  }
  const state = found === null ? 'missing' : 'empty';
  if (!renew) {
    if (volumePresence(volume) === 'present') {
      throw new Error(
        `${file} is ${state}, while the stack has the Docker volume ${volume}, which holds ` +
          `${holds}: a new one is never generated over a stack that is there. ${wayOut} ` +
          'The stack has not been changed.',
      );
    }
    if (found !== null) {
      throw new Error(`${file} is empty. Remove it, or restore it from a copy (mode 0600).`);
    }
    if (!generate) {
      return UNUSED_SECRET_PLACEHOLDER;
    }
  }
  const value = make();
  const write = () => {
    mkdirSync(cacheDir, { recursive: true });
    // Removed first: an empty file would keep its own mode.
    rmSync(file, { force: true });
    writeFileSync(file, `${value}\n`, { mode: 0o600 });
  };
  if (pending === undefined) {
    write();
  } else {
    pending.push(write);
  }
  return value;
}
