// The generation of the API clients (openapi-client.mjs): what is stale in a generated folder, the
// headers, and that both generated clients load in Node itself, which strips the types of the
// packages' TypeScript at run time and refuses syntax it cannot strip (an enum, for example), as
// the fetch client of @hey-api is checked neither by tsc (`@ts-nocheck`) nor by ESLint.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import { headerOf, staleFiles } from './openapi-client.mjs';

/** @type {string | undefined} */
let folder;
afterEach(() => {
  if (folder !== undefined) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe('staleFiles', () => {
  it('names the changed, missing, and extra files of a generated folder', () => {
    folder = mkdtempSync(join(tmpdir(), 'openapi-client-test-'));
    mkdirSync(join(folder, 'client'));
    writeFileSync(join(folder, 'same.ts'), 'a');
    writeFileSync(join(folder, 'changed.ts'), 'old');
    writeFileSync(join(folder, 'client', 'extra.ts'), 'x');
    const expected = new Map([
      ['same.ts', 'a'],
      ['changed.ts', 'new'],
      ['missing.ts', 'm'],
    ]);

    expect(staleFiles(folder, expected)).toEqual(['changed.ts', 'client/extra.ts', 'missing.ts']);
    expect(staleFiles(join(folder, 'none'), new Map([['a.ts', 'a']]))).toEqual(['a.ts']);
  });
});

describe('headerOf', () => {
  it('turns type checking off for the fetch client only', () => {
    expect(headerOf('client/client.gen.ts', ['Generated.'])).toContain('// @ts-nocheck');
    expect(headerOf('core/utils.gen.ts', ['Generated.'])).toContain('// @ts-nocheck');
    expect(headerOf('sdk.gen.ts', ['Generated.'])).not.toContain('@ts-nocheck');
    expect(headerOf('types.gen.ts', ['Generated.'])).toBe('// Generated.\n');
  });
});

describe('the generated clients', () => {
  it.each(['packages/healthydata-client/src/index.ts', 'packages/app-api-client/src/index.ts'])(
    'load in Node, which strips their types: %s',
    (entry) => {
      const result = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', `await import(${JSON.stringify(join(REPO_ROOT, entry))});`],
        { cwd: REPO_ROOT, encoding: 'utf8' },
      );
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );
});
