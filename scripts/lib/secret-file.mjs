// The user's secret files of the preview under .cache/ (the DNS credentials of the ACME sidecar,
// the mail credentials of iteration 20c): readable and writable by their owner only, which
// docs/testing.md asks (mode 0600), and parsed as KEY=VALUE lines in which every key comes once,
// so that a placeholder or an old secret further down never silently replaces the real one.

import { statSync } from 'node:fs';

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

/**
 * Parses a `KEY=VALUE` file: `#` comments and blank lines ignored, a value optionally in quotes,
 * only the `known` keys, each once, so that a typo does not pass as an absent optional value.
 * `what` names the file in the errors ("mail credentials").
 */
export function parseKeyValueFile(text, known, what) {
  const values = {};
  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      return;
    }
    const match = /^([A-Z_]+)=(.*)$/.exec(trimmed);
    if (match === null || !known.includes(match[1])) {
      throw new Error(`line ${index + 1} of the ${what} is no KEY=VALUE of ${known.join(', ')}`);
    }
    refuseRepeatedKey(values, match[1], index + 1, what);
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  });
  return values;
}

/** Refuses a key that a KEY=VALUE file has given before. */
export function refuseRepeatedKey(values, key, line, what) {
  if (Object.hasOwn(values, key)) {
    throw new Error(`line ${line} of the ${what} gives ${key} a second time: keep one line for it`);
  }
}
