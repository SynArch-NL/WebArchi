// The rules of the check of the paths in backticks (scripts/lib/doc-paths.mjs, issue #292): which
// Markdown it reads, which code spans it takes as paths of this repository, and what it reports.

import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  codeSpans,
  folderEntries,
  isCheckedDocument,
  missingPaths,
  repositoryPath,
  TOP_LEVEL_FOLDERS,
} from './doc-paths.mjs';
import { REPO_ROOT } from './healthydata.mjs';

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

  /** The texts of the code spans of `lines`. */
  const spansOf = (lines) => codeSpans(lines.join('\n')).map((span) => span.text);

  it('closes a fenced code block only with a fence at least as long and nothing after it', () => {
    // A shorter fence inside a longer one, as in an example of Markdown, closes nothing.
    expect(
      spansOf([
        '````markdown',
        '```bash',
        '`docs/example-only.md`',
        '```',
        '````',
        '`docs/todo.md`',
      ]),
    ).toEqual(['docs/todo.md']);
    // A fence with an info string opens a block, and closes none.
    expect(spansOf(['```bash', '```text', '`docs/in-fence.md`', '```', '`docs/after.md`'])).toEqual(
      ['docs/after.md'],
    );
    // White space after the closing fence is allowed.
    expect(spansOf(['```', '`docs/in-fence.md`', '```  ', '`docs/after.md`'])).toEqual([
      'docs/after.md',
    ]);
  });

  it('skips a fenced code block in a list item, indented as the text of the item', () => {
    // The form of the numbered steps in docs/testing.md: a fence five columns in, in a list in a list.
    expect(
      spansOf([
        '- **The mail:** `docs/a.md`',
        '  1. The sender.',
        '  2. The registration:',
        '',
        '     ```powershell',
        '     cat `docs/in-fence.md`',
        '     ```',
        '',
        '     The test answers `docs/b.md`.',
        '  3. The scope `docs/c.md`.',
      ]),
    ).toEqual(['docs/a.md', 'docs/b.md', 'docs/c.md']);
    // A fence four columns in, in an item whose text starts two columns in, also by a tab.
    expect(
      spansOf(['- Step:', '', '    ```text', '    `docs/in-fence.md`', '    ```', '`docs/x.md`']),
    ).toEqual(['docs/x.md']);
    expect(
      spansOf(['- Step:', '', '\t```text', '\t`docs/in-fence.md`', '\t```', '`docs/x.md`']),
    ).toEqual(['docs/x.md']);
    // A fence right after the marker.
    expect(spansOf(['1. ```bash', '   `docs/in-fence.md`', '   ```', '2. `docs/x.md`'])).toEqual([
      'docs/x.md',
    ]);
    // A lazy line goes on with the item's paragraph, and so keeps the item open.
    expect(
      spansOf([
        '- An item,',
        'lazily `docs/lazy.md`.',
        '',
        '    ```text',
        '    `docs/in-fence.md`',
        '    ```',
        '`docs/x.md`',
      ]),
    ).toEqual(['docs/lazy.md', 'docs/x.md']);
  });

  it("ends a list item, and the fenced code block in it, at a line left of the item's text", () => {
    expect(spansOf(['- Step:', '', '  ```bash', '  `docs/in-fence.md`', '`docs/x.md`'])).toEqual([
      'docs/x.md',
    ]);
    // An item without text, or with indented code after its marker, has its text one column after
    // the marker.
    expect(spansOf(['-', '  ```', '  `docs/in-fence.md`', ' `docs/x.md`'])).toEqual(['docs/x.md']);
    expect(spansOf(['-      code', '', '  ```', '  `docs/in-fence.md`', ' `docs/x.md`'])).toEqual([
      'docs/x.md',
    ]);
    // A heading or a block quote ends the item, as does a paragraph after a blank line: four
    // columns are then indented code, and two columns a paragraph.
    for (const block of ['# A heading', '> A quote']) {
      expect(spansOf(['- An item', block, '', '    ```text', '  `docs/x.md`'])).toEqual([
        'docs/x.md',
      ]);
    }
    expect(
      spansOf(['- An item', '', 'A paragraph `docs/p.md`.', '', '    ```text', '  `docs/x.md`']),
    ).toEqual(['docs/p.md', 'docs/x.md']);
  });

  it('takes no line indented four columns past its container as a fence', () => {
    expect(spansOf(['Text.', '', '    ```text', '', '`docs/x.md`'])).toEqual(['docs/x.md']);
    expect(spansOf(['Text.', '', '\t```text', '', '`docs/x.md`'])).toEqual(['docs/x.md']);
    // Nor as a closing fence.
    expect(
      spansOf(['```', '`docs/in-fence.md`', '    ```', '`docs/still.md`', '```', '`docs/x.md`']),
    ).toEqual(['docs/x.md']);
  });

  it('opens no fence at a line that starts with a code span of three backticks or more', () => {
    expect(
      spansOf(['```` ``` ```` opens a fence; see `docs/a.md`.', '', 'And `docs/b.md`.']),
    ).toEqual(['```', 'docs/a.md', 'docs/b.md']);
    expect(spansOf(['```name``` and `docs/a.md`', '`docs/b.md`'])).toEqual([
      'name',
      'docs/a.md',
      'docs/b.md',
    ]);
    // A tilde fence's info string may hold a backtick.
    expect(spansOf(['~~~ `x`', '`docs/in-fence.md`', '~~~', '`docs/b.md`'])).toEqual(['docs/b.md']);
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

  it('gives the word right before a span, and none past an opening parenthesis', () => {
    expect(codeSpans('on branch `docs/x` (branch `docs/y`)').map((s) => s.wordBefore)).toEqual([
      'branch',
      'branch',
    ]);
    // A path in parentheses after the word, as in the agreements' "follow that branch (`docs/…`".
    expect(
      codeSpans('follow that branch (`docs/testing.md`, x) and branch  `docs/z`').map(
        (s) => s.wordBefore,
      ),
    ).toEqual(['', 'branch']);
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

  it('takes a top-level folder alone with its slash, so that a removed one is reported', () => {
    expect(pathOf('docs/')).toBe('docs/');
    expect(pathOf('archi-master/')).toBe('archi-master/');
    expect(pathOf('./scripts/')).toBe('scripts/');
  });

  it('takes no span that names no top-level entry with a slash', () => {
    for (const text of [
      'README.md',
      'docs',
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
      'apps/web/src/…/OpenModel.tsx',
      'docs/…',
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

  it('reads a span relative to the folder of a document below the root, when its first part is an entry there', () => {
    const local = { folder: 'infra/docker', entries: new Set(['pki', 'README.md', 'docs']) };
    const relative = (text) =>
      repositoryPath({ text, inLinkToAddress: false, wordBefore: '' }, TOP_LEVEL, local);
    expect(relative('pki/wait-for-files.sh')).toBe('infra/docker/pki/wait-for-files.sh');
    expect(relative('pki/')).toBe('infra/docker/pki/');
    expect(relative('./pki/ca-entrypoint.sh:12')).toBe('infra/docker/pki/ca-entrypoint.sh');
    // A top-level folder comes first, and a name that is no entry of the folder is no path.
    expect(relative('docs/testing.md')).toBe('docs/testing.md');
    expect(relative('adr/README.md')).toBeUndefined();
    expect(relative('pki/../web-config.sh')).toBeUndefined();
    expect(relative('pki/<name>.sh')).toBeUndefined();
    expect(relative('README.md')).toBeUndefined();
    // At the root the top-level entries are the folder's own.
    expect(
      repositoryPath({ text: 'pki/x.sh', inLinkToAddress: false, wordBefore: '' }, TOP_LEVEL, {
        folder: '',
        entries: new Set(['pki']),
      }),
    ).toBeUndefined();
  });
});

describe('the entries of the folders', () => {
  it('names the entries of every folder that holds a file, the root as the empty path', () => {
    const entries = folderEntries([
      'README.md',
      'archi-master',
      'infra/docker/README.md',
      'infra/docker/pki/wait-for-files.sh',
    ]);
    expect(Object.fromEntries([...entries].map(([folder, names]) => [folder, [...names]]))).toEqual(
      {
        '': ['README.md', 'archi-master', 'infra'],
        infra: ['docker'],
        'infra/docker': ['README.md', 'pki'],
        'infra/docker/pki': ['wait-for-files.sh'],
      },
    );
  });
});

describe('the top-level folders', () => {
  it('hold every top-level folder of this checkout, so that a renamed one stays checked', () => {
    // The files Git tracks or would add; the Archi submodule is one entry, a folder on disk.
    const result = spawnSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    const folders = new Set(
      result.stdout
        .split('\0')
        .filter((file) => file !== '')
        .filter(
          (file) =>
            file.includes('/') ||
            (statSync(join(REPO_ROOT, file), { throwIfNoEntry: false })?.isDirectory() ?? false),
        )
        .map((file) => file.split('/')[0]),
    );
    expect(folders.has('docs')).toBe(true);
    expect(folders.has('archi-master')).toBe(true);
    expect([...folders].filter((folder) => !TOP_LEVEL_FOLDERS.includes(folder))).toEqual([]);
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
        'Follow that branch (`docs/gone.md`, "A section"); the build writes `apps/web/dist`.',
      ].join('\n'),
    ],
    ['docs/testing.md', 'Also `docs/todo.md:3`.'],
  ]);
  const existing = new Set(['docs/plan.md', '.github/workflows/ci.yml']);
  const asked = [];
  const missing = missingPaths(documents, {
    topLevel: TOP_LEVEL,
    exists: (path) => existing.has(path),
    // As Git does for the pattern `dist/`: only a path with its slash matches when it is absent.
    ignored: (paths) => {
      asked.push(...paths);
      return new Set(paths.filter((path) => path.startsWith('apps/web/dist/')));
    },
  });

  it('reports each span whose path does not exist, with its document and line', () => {
    expect(missing).toEqual([
      { document: 'README.md', line: 1, span: 'docs/todo.md', path: 'docs/todo.md' },
      { document: 'README.md', line: 8, span: 'docs/gone.md', path: 'docs/gone.md' },
      { document: 'docs/testing.md', line: 1, span: 'docs/todo.md:3', path: 'docs/todo.md' },
    ]);
  });

  it('asks Git once about the missing paths, with and without a slash, and leaves out what it ignores', () => {
    expect(asked).toEqual([
      'docs/todo.md',
      'docs/todo.md/',
      'apps/web/dist/',
      'docs/gone.md',
      'docs/gone.md/',
      'apps/web/dist',
    ]);
  });

  it('reports a path relative to its document and a top-level folder alone, as read', () => {
    const reported = missingPaths(
      new Map([
        ['infra/docker/README.md', 'The scripts `pki/gone.sh` and `pki/here.sh`.'],
        ['README.md', 'The flows are in `tests/`, the documents in `docs/`.'],
      ]),
      {
        topLevel: new Set(['tests', 'docs', 'infra', 'README.md']),
        entries: new Map([['infra/docker', new Set(['README.md', 'pki'])]]),
        exists: (path) => ['infra/docker/pki/here.sh', 'docs/'].includes(path),
        ignored: () => new Set(),
      },
    );
    expect(reported).toEqual([
      {
        document: 'infra/docker/README.md',
        line: 1,
        span: 'pki/gone.sh',
        path: 'infra/docker/pki/gone.sh',
      },
      { document: 'README.md', line: 1, span: 'tests/', path: 'tests/' },
    ]);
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
