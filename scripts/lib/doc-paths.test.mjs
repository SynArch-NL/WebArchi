// The rules of the check of the paths in backticks (scripts/lib/doc-paths.mjs, issue #292): which
// Markdown it reads, which code spans it takes as paths of this repository, and what it reports.

import { describe, expect, it } from 'vitest';

import { codeSpans, isCheckedDocument, missingPaths, repositoryPath } from './doc-paths.mjs';

const TOP_LEVEL = new Set(['apps', 'docs', 'scripts', 'archi-master', '.github', 'README.md']);

/** The path that a span of plain text names, as `repositoryPath` reads it. */
const pathOf = (text, context = {}) =>
  repositoryPath({ text, inLinkToAddress: false, wordBefore: '', ...context }, TOP_LEVEL);

describe('the documents the check reads', () => {
  it('reads every Markdown file but the commit summaries and the Archi reference source', () => {
    expect(isCheckedDocument('README.md')).toBe(true);
    expect(isCheckedDocument('docs/testing.md')).toBe(true);
    expect(isCheckedDocument('infra/docker/README.md')).toBe(true);
    expect(isCheckedDocument('docs/commit-summaries/commit-summary-292-status-as-today.md')).toBe(
      false,
    );
    expect(isCheckedDocument('archi-master/README.md')).toBe(false);
    expect(isCheckedDocument('docs/testing.txt')).toBe(false);
  });
});

describe('the code spans of a text', () => {
  it('finds spans of one and of two backticks, with their lines', () => {
    const spans = codeSpans('A `docs/a.md` and ``b ` c``.\r\nThen `scripts/x.mjs`.');
    expect(spans.map(({ line, text }) => [line, text])).toEqual([
      [1, 'docs/a.md'],
      [1, 'b ` c'],
      [2, 'scripts/x.mjs'],
    ]);
  });

  it('takes one space off each end only when both ends have one', () => {
    expect(codeSpans('`` `x` `` and ` y`').map((span) => span.text)).toEqual(['`x`', ' y']);
  });

  it('leaves a backtick without its closing run as text', () => {
    expect(codeSpans('one ` alone').map((span) => span.text)).toEqual([]);
    expect(codeSpans('``docs/a.md` b').map((span) => span.text)).toEqual([]);
    // The first two backticks pair; the third has no partner.
    expect(codeSpans('a ` b `docs/a.md`').map((span) => span.text)).toEqual(['b']);
  });

  it('skips fenced code blocks of backticks and of tildes until their own closing fence', () => {
    const text = [
      '```bash',
      'cat `docs/in-fence.md`',
      '~~~',
      '```',
      '`docs/after.md`',
      '~~~~',
      '`docs/tilde.md`',
      '```',
      '~~~~',
      '`docs/end.md`',
    ].join('\n');
    expect(codeSpans(text).map(({ line, text: span }) => [line, span])).toEqual([
      [5, 'docs/after.md'],
      [10, 'docs/end.md'],
    ]);
  });

  it('marks a span in the text of a link to an address, and not one in a link in the tree', () => {
    const [far, near, plain] = codeSpans(
      'See [`docs/api/api-layer.md`](https://example.org/x/docs/api/api-layer.md), ' +
        '[`docs/testing.md`](docs/testing.md), and `docs/a.md`.',
    );
    expect(far.inLinkToAddress).toBe(true);
    expect(near.inLinkToAddress).toBe(false);
    expect(plain.inLinkToAddress).toBe(false);
  });

  it('gives the word before a span, past an opening parenthesis', () => {
    expect(codeSpans('on branch `docs/x` (branch `docs/y`)').map((s) => s.wordBefore)).toEqual([
      'branch',
      'branch',
    ]);
  });
});

describe('the repository path of a span', () => {
  it('takes a path below a top-level folder of the repository', () => {
    expect(pathOf('docs/testing.md')).toBe('docs/testing.md');
    expect(pathOf('scripts/lib/')).toBe('scripts/lib/');
    expect(pathOf('.github/workflows/ci.yml')).toBe('.github/workflows/ci.yml');
    expect(pathOf('archi-master/com.archimatetool.model/model/archimate.ecore')).toBe(
      'archi-master/com.archimatetool.model/model/archimate.ecore',
    );
  });

  it('leaves off a line number, an anchor, and a leading ./', () => {
    expect(pathOf('apps/web/src/x.ts:12')).toBe('apps/web/src/x.ts');
    expect(pathOf('apps/web/src/x.ts:12-30')).toBe('apps/web/src/x.ts');
    expect(pathOf('docs/testing.md#ci')).toBe('docs/testing.md');
    expect(pathOf('./scripts/stack.mjs')).toBe('scripts/stack.mjs');
  });

  it('takes no span that names no path below a top-level entry', () => {
    for (const text of [
      'README.md',
      'docs',
      'docs/',
      'testing.md',
      'adr/README.md',
      '.cache/preview-settings',
      'node_modules/vitest',
      '/etc/hosts',
      '/api/models',
      '~/code/WebArchi',
      '@webarchi/core',
      'com.archimatetool.model/model/archimate.ecore',
      'pnpm stack:test:up',
    ]) {
      expect(pathOf(text), text).toBeUndefined();
    }
  });

  it('takes no placeholder, glob, address, or variable', () => {
    for (const text of [
      'docs/commit-summaries/commit-summary-<topic>.md',
      'docs/commit-summaries/commit-summary-iteration02-*.md',
      'apps/*/test',
      'scripts/**/*.test.mjs',
      'docs/{a,b}.md',
      'docs/a?.md',
      'docs/$NAME.md',
      'apps/web/src/...',
      'docs/../README.md',
      'docs/./testing.md',
      'https://github.com/SynArch-NL/WebArchi/blob/main/docs/testing.md',
      'docs/a b.md',
    ]) {
      expect(pathOf(text), text).toBeUndefined();
    }
  });

  it('takes no file of another repository named with a link, and no branch', () => {
    expect(pathOf('docs/api/api-layer.md', { inLinkToAddress: true })).toBeUndefined();
    expect(pathOf('docs/292-status-as-today', { wordBefore: 'branch' })).toBeUndefined();
    expect(pathOf('docs/a', { wordBefore: 'Branches' })).toBeUndefined();
    expect(pathOf('docs/testing.md', { wordBefore: 'in' })).toBe('docs/testing.md');
  });

  it('takes no removed file named with a commit that has it', () => {
    expect(pathOf('2f0fbfa:apps/web/src/spike/jointjs.ts')).toBeUndefined();
  });
});

describe('the paths that do not exist', () => {
  const documents = new Map([
    [
      'README.md',
      [
        'The plan is in `docs/plan.md` and `docs/todo.md`, the CI in `.github/workflows/ci.yml`.',
        'The build writes `apps/web/dist/`; HealthyData has',
        '[`docs/api/api-layer.md`](https://example.org/docs/api/api-layer.md).',
        '```bash',
        'cat docs/gone.md `docs/gone.md`',
        '```',
        'The spike was `2f0fbfa:apps/web/src/spike/jointjs.ts`, on branch `docs/old-branch`.',
      ].join('\n'),
    ],
    ['docs/testing.md', 'Also `docs/todo.md:3`.'],
  ]);
  const existing = new Set(['docs/plan.md', '.github/workflows/ci.yml']);
  const asked = [];
  const missing = missingPaths(documents, {
    topLevel: TOP_LEVEL,
    exists: (path) => existing.has(path),
    ignored: (paths) => {
      asked.push(...paths);
      return new Set(paths.filter((path) => path.startsWith('apps/web/dist/')));
    },
  });

  it('reports each span whose path does not exist, with its document and line', () => {
    expect(missing).toEqual([
      { document: 'README.md', line: 1, span: 'docs/todo.md', path: 'docs/todo.md' },
      { document: 'docs/testing.md', line: 1, span: 'docs/todo.md:3', path: 'docs/todo.md' },
    ]);
  });

  it('asks Git once about the missing paths, and leaves out what it ignores', () => {
    expect(asked).toEqual(['docs/todo.md', 'apps/web/dist/']);
  });

  it('reports nothing, and asks nothing, when every path exists', () => {
    const none = missingPaths(new Map([['README.md', '`docs/plan.md`']]), {
      topLevel: TOP_LEVEL,
      exists: () => true,
      ignored: () => {
        throw new Error('not asked');
      },
    });
    expect(none).toEqual([]);
  });
});
