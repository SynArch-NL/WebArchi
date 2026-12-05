// The script scripts/check-docs.mjs (`pnpm docs:check`, issue #292) as `pnpm check` and CI run it:
// started with Node in a small repository of its own, judged by its exit status and its output.
// The rules it applies are tested in doc-paths.test.mjs and repository-layout.test.mjs.

import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';

const SCRIPTS = [
  'scripts/check-docs.mjs',
  'scripts/lib/doc-paths.mjs',
  'scripts/lib/installation-values.mjs',
  'scripts/lib/invisible-characters.mjs',
  'scripts/lib/paragraph-lengths.mjs',
  'scripts/lib/repository-layout.mjs',
  'scripts/lib/third-party-notices.mjs',
];

const LAYOUT = ['```text', 'apps/', '  web/', 'packages/', '  core/', '```'].join('\n');

/** The files of a repository whose documents and layout lists match its tree. */
const BASE = {
  'README.md': `# A project\n\nSee \`docs/testing.md\`.\n\n## Repository layout\n\n${LAYOUT}\n`,
  'docs/development-agreements.md': `# Agreements\n\nLayout:\n\n${LAYOUT}\n`,
  'docs/testing.md': '# Testing\n',
  'scripts/paragraph-lengths.json': '{ "docs/testing.md": 0 }\n',
  'apps/web/package.json': '{}\n',
  'packages/core/package.json': '{}\n',
  'tests/gui/a.spec.ts': '\n',
  '.gitignore': 'dist/\nnode_modules/\n',
};

const base = mkdtempSync(join(tmpdir(), 'check-docs-'));
// Git without the user's or the system's configuration, so that no global ignore file counts.
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: join(base, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
};
writeFileSync(env.GIT_CONFIG_GLOBAL, '');
let count = 0;

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

/**
 * Runs the script in a new folder with the files of `BASE`, changed by `files` (a value of
 * undefined leaves a file out), made a repository unless `repository` is false: untracked files
 * count, as they do for the script.
 */
function check(files = {}, { repository = true } = {}) {
  count += 1;
  const root = join(base, `repository-${count}`);
  for (const [file, text] of Object.entries({ ...BASE, ...files })) {
    if (text !== undefined) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
  }
  for (const script of SCRIPTS) {
    mkdirSync(dirname(join(root, script)), { recursive: true });
    copyFileSync(join(REPO_ROOT, script), join(root, script));
  }
  if (repository) {
    const init = spawnSync('git', ['init', '-q'], { cwd: root, env, encoding: 'utf8' });
    expect(init.status, init.stderr).toBe(0);
  }
  return spawnSync(process.execPath, [join(root, 'scripts/check-docs.mjs')], {
    cwd: root,
    // Git looks for a repository no higher than the folder of the test's repositories.
    env: { ...env, GIT_CEILING_DIRECTORIES: base },
    encoding: 'utf8',
  });
}

describe('pnpm docs:check', () => {
  it('passes, and says so, when the documents match the tree', () => {
    const result = check();
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('The paths in backticks of 3 Markdown files exist');
  });

  it('fails on a path in backticks that does not exist, and names its document and line', () => {
    const result = check({ 'docs/testing.md': '# Testing\n\nThe plan is in `docs/todo.md:3`.\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'docs/testing.md:3: `docs/todo.md:3` is no file or folder of the repository',
    );
    expect(result.stdout).toBe('');
  });

  it('fails on a layout list that misses a folder, also when every path exists', () => {
    const result = check({ 'packages/oidc-mock/package.json': '{}\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'README.md: the layout list under packages/, not listed: oidc-mock',
    );
    expect(result.stdout).toBe('');
  });

  it('fails on a top-level folder that was renamed or removed, alone or with a path below it', () => {
    const result = check({
      'tests/gui/a.spec.ts': undefined,
      'docs/testing.md':
        '# Testing\n\nThe GUI flows are in `tests/gui/`.\n\nThe tests: `tests/`.\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('docs/testing.md:3: `tests/gui/`');
    expect(result.stderr).toContain('docs/testing.md:5: `tests/` is no file or folder');
  });

  it('fails on a path relative to its document that does not exist, and names it as read', () => {
    const result = check({
      'infra/docker/pki/here.sh': '\n',
      'infra/docker/README.md': '# Stacks\n\nThe scripts `pki/here.sh` and `pki/gone.sh`.\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'infra/docker/README.md:3: `pki/gone.sh` (infra/docker/pki/gone.sh) is no file or folder of the repository',
    );
    expect(result.stderr).not.toContain('here.sh');
  });

  it('fails on a paragraph over the length beyond the listed number, and names it (#332)', () => {
    const long = 'A sentence that goes on. '.repeat(41);
    const result = check({ 'docs/testing.md': `# Testing\n\n${long}\n\nShort.\n` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('docs/testing.md:3: 1024 characters');
    expect(result.stderr).toContain(
      'docs/testing.md: 1 paragraphs or cells over 1000 characters, 0 listed: shorten the new ones (#310)',
    );
  });

  it('fails on a listed number that is higher than the document has, so that it only goes down', () => {
    const result = check({ 'scripts/paragraph-lengths.json': '{ "docs/testing.md": 1 }\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'docs/testing.md: 0 paragraphs or cells over 1000 characters, 1 listed: lower its number in scripts/paragraph-lengths.json',
    );
  });

  it('fails on a listed document that is gone', () => {
    const result = check({ 'scripts/paragraph-lengths.json': '{ "docs/gone.md": 0 }\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'docs/gone.md: the document is gone; take it off scripts/paragraph-lengths.json',
    );
  });

  it('fails on a notice that names a file that no Archi plugin has, or a folder (#332)', () => {
    const result = check({
      'THIRD_PARTY_NOTICES.md': [
        '# Notices',
        '',
        'From `model/archimate.ecore` and `src/com/archimatetool/Gone.java`.',
        '',
        'From `src/com/archimatetool/model`, a folder.',
        '',
      ].join('\n'),
      'archi-master/com.archimatetool.model/model/archimate.ecore': '<ecore/>\n',
      'archi-master/com.archimatetool.model/src/com/archimatetool/model/IFolder.java': '\n',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      [
        'THIRD_PARTY_NOTICES.md:3: `src/com/archimatetool/Gone.java` is no file of a plugin of archi-master/',
        'THIRD_PARTY_NOTICES.md:5: `src/com/archimatetool/model` is no file of a plugin of archi-master/',
        '',
      ].join('\n'),
    );
  });

  it('fails on a raw invisible character in any text file, beyond the lint list (#330, #332)', () => {
    // Put together here, so that this file passes the check itself.
    const [zeroWidth, separator] = [0x200b, 0x2028].map((code) => String.fromCodePoint(code));
    const listed = JSON.stringify({
      'apps/web/src/a.ts': { 'webarchi/no-invisible-characters': { count: 1 } },
    });
    const result = check({
      'docs/testing.md': `# Testing\n\nA word${zeroWidth}.\n`,
      'apps/web/src/style.css': `a {${separator}}\n`,
      'apps/web/src/a.ts': `const a = '${zeroWidth}';\n`,
      'eslint-suppressions.json': listed,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      [
        'apps/web/src/style.css:1:4: raw U+2028',
        'docs/testing.md:3:7: raw U+200B',
        '2 raw invisible character(s) or non-character(s): write each as an escape or an entity, or take it out (#330).',
        '',
      ].join('\n'),
    );
  });

  it('fails, and says why, when Git cannot read the repository', () => {
    const result = check({}, { repository: false });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('git ls-files -z --cached --others --exclude-standard failed:');
    expect(result.stdout).toBe('');
  });

  it('passes a build folder that Git ignores, named with or without its slash, before a build', () => {
    const result = check({
      'docs/testing.md':
        '# Testing\n\nThe build writes `apps/web/dist` and `apps/web/dist/index.html`.\n',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it("fails on an installation's value in any file, a commit summary too, and names no value", () => {
    // Put together here, so that this file passes the check itself (#291).
    const address = ['someone', 'company.nl'].join('@');
    const lan = ['192', '168', '178', '20'].join('.');
    const result = check({
      'docs/commit-summaries/commit-summary-x.md': `# Summary\n\nMail ${address}.\n`,
      'apps/web/test/a.test.ts': `const peer = '${lan}';\n`,
      'archi-master/about.html': `${address} ${lan}\n`,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'docs/commit-summaries/commit-summary-x.md:3:6: an e-mail address outside the names',
    );
    expect(result.stderr).toContain(
      'apps/web/test/a.test.ts:1:15: an address of a private network',
    );
    expect(result.stderr).toContain('2 value(s) of an installation');
    expect(result.stderr).not.toContain('archi-master');
    expect(result.stderr).not.toContain('company');
    expect(result.stderr).not.toContain(lan);
    expect(result.stdout).toBe('');
  });

  it('reads no commit summary', () => {
    const result = check({
      'docs/commit-summaries/commit-summary-x.md': 'Removed `docs/todo.md`.\n',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('of 3 Markdown files');
  });
});
