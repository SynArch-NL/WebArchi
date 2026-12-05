// The layout lists of README.md and of the development agreements §5 name every folder under apps/
// and packages/, and none that is gone (scripts/lib/repository-layout.mjs, issue #292): the rules,
// and the lists of this checkout.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import {
  foldersOf,
  LAYOUT_LISTS,
  layoutBlock,
  layoutProblems,
  listedUnder,
} from './repository-layout.mjs';

const README = [
  '# A project',
  '',
  '```text',
  'not/ the layout',
  '```',
  '',
  '## Repository layout',
  '',
  '```text',
  'apps/',
  '  web/            the web app',
  'packages/',
  '  core/           the core',
  '  healthydata-client/  a long name',
  'tests/',
  '  gui/            not listed under packages/',
  '```',
].join('\n');

describe('a layout list', () => {
  it('is the first fenced block after its marker, and names the folders indented below each top', () => {
    const block = layoutBlock(README, /^## Repository layout/);
    expect(listedUnder(block, 'apps')).toEqual(['web']);
    expect(listedUnder(block, 'packages')).toEqual(['core', 'healthydata-client']);
    expect(listedUnder(block, 'scripts')).toBeUndefined();
    expect(layoutBlock(README, /^## Elsewhere/)).toBeUndefined();
    expect(layoutBlock('## Repository layout\n```text\napps/', /^## Repository layout/)).toBe(
      undefined,
    );
  });

  it('counts a folder under apps/ or packages/ when it holds a file', () => {
    const folders = foldersOf(['apps/web/package.json', 'packages/core/src/a.ts', 'apps/x.md']);
    expect([...(folders.get('apps') ?? [])]).toEqual(['web']);
    expect([...(folders.get('packages') ?? [])]).toEqual(['core']);
  });

  it('reports the folders a list misses and the ones it names that are gone', () => {
    const documents = new Map([
      ['README.md', README],
      [
        'docs/development-agreements.md',
        'Layout:\n\n```text\napps/\n  web/\npackages/\n  core/\n```',
      ],
    ]);
    const folders = foldersOf([
      'apps/web/a',
      'packages/core/a',
      'packages/oidc-mock/a',
      'packages/healthydata-client/a',
    ]);
    expect(layoutProblems(documents, folders)).toEqual([
      {
        document: 'README.md',
        problem: 'the layout list under packages/, not listed: oidc-mock',
      },
      {
        document: 'docs/development-agreements.md',
        problem: 'the layout list under packages/, not listed: healthydata-client, oidc-mock',
      },
    ]);
    expect(
      layoutProblems(documents, foldersOf(['apps/web/a', 'packages/core/a', 'packages/x/a'])),
    ).toEqual([
      {
        document: 'README.md',
        problem:
          'the layout list under packages/, not listed: x; listed but gone: healthydata-client',
      },
      {
        document: 'docs/development-agreements.md',
        problem: 'the layout list under packages/, not listed: x',
      },
    ]);
  });

  it('reports a document without its list', () => {
    const folders = foldersOf(['apps/web/a', 'packages/core/a', 'packages/healthydata-client/a']);
    expect(layoutProblems(new Map([['README.md', README]]), folders)).toEqual([
      {
        document: 'docs/development-agreements.md',
        problem: 'no layout block after a line that matches /^Layout:/',
      },
    ]);
    const withoutApps = new Map([
      ['README.md', README],
      [
        'docs/development-agreements.md',
        'Layout:\n```text\npackages/\n  core/\n  healthydata-client/\n```',
      ],
    ]);
    expect(layoutProblems(withoutApps, folders)).toEqual([
      { document: 'docs/development-agreements.md', problem: 'the layout block names no apps/' },
    ]);
  });
});

describe('the layout lists of this checkout', () => {
  it('name every folder under apps/ and packages/, and only those', () => {
    // The files Git tracks or would add: a folder left with only ignored files after a switch of
    // branches does not count.
    const result = spawnSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps/', 'packages/'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    const folders = foldersOf(result.stdout.split('\0').filter((file) => file !== ''));
    expect(folders.get('apps')?.size).toBeGreaterThan(0);
    expect(folders.get('packages')?.size).toBeGreaterThan(0);
    const documents = new Map(
      LAYOUT_LISTS.map(({ document }) => [
        document,
        readFileSync(join(REPO_ROOT, document), 'utf8'),
      ]),
    );
    expect(layoutProblems(documents, folders)).toEqual([]);
  });
});
