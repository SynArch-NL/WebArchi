// The licences of the packages in the web's bundle (`licences/plugin.ts`, #666, ADR-0023): a small
// project of its own is built with the plugin, so that a test says what its packages ship. The build
// of the web itself runs in CI and in the web's image, and fails there on what fails here.

import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { build, type Plugin } from 'vite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ListedLicence } from '../licences/listed.ts';
import { bundledLicences, PACKAGES_FILE } from '../licences/plugin.ts';

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'webarchi-licences-')));
  write('index.html', '<script type="module" src="/main.js"></script>');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, text: string | Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/** A package in the project: its `package.json`, its module, and its other files. */
function addPackage(name: string, files: Record<string, string>, manifest: object = {}) {
  write(
    `node_modules/${name}/package.json`,
    JSON.stringify({ name, version: '1.2.3', type: 'module', license: 'MIT', ...manifest }),
  );
  write(`node_modules/${name}/index.js`, `export const text = 'code of ${name}';`);
  for (const [path, text] of Object.entries(files)) {
    write(`node_modules/${name}/${path}`, text);
  }
}

/** Builds the project, and reads the file that the plugin wrote. */
async function packagesFile(main: string, listed: readonly ListedLicence[], more: Plugin[] = []) {
  write('main.js', main);
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [bundledLicences(listed), ...more],
  });
  return readFileSync(join(root, 'dist', PACKAGES_FILE), 'utf8');
}

/** The packages that the file names, each with its licence. */
const named = (file: string) =>
  [...file.matchAll(/^={80}\n(.+)\nLicence: (.+)\n={80}$/gm)].map(
    ([, name, licence]) => `${name}: ${licence}`,
  );

const use = (...names: string[]) =>
  names
    .map((name, at) => `import { text as t${at} } from '${name}'; console.log(t${at});`)
    .join('');

const LISTED: ListedLicence = {
  packages: ['bare'],
  licence: 'MIT',
  source: 'https://example.org/bare/LICENSE',
  text: 'The text of bare',
};

describe('the licences of the packages in the bundle', () => {
  it('names every package whose code is in it, with all the licence texts and notices it ships', async () => {
    addPackage('ships', { LICENSE: 'The text of ships', 'README.md': 'The readme of ships' });
    addPackage(
      '@scope/two',
      { 'LICENCE-MIT.txt': 'The first of two', NOTICE: 'The notice of two' },
      { license: '(MIT OR Apache-2.0)' },
    );
    addPackage('unused', { LICENSE: 'The text of unused' });
    const file = await packagesFile(
      `import { text as unused } from 'unused'; ${use('ships', '@scope/two')}`,
      [],
    );
    // Vite's own code that every page starts with has its licence too.
    expect(named(file)).toEqual([
      '@scope/two 1.2.3: (MIT OR Apache-2.0)',
      'ships 1.2.3: MIT',
      expect.stringMatching(/^vite \d+\.\d+\.\d+: MIT$/),
    ]);
    for (const text of ['The text of ships', 'The first of two', 'The notice of two']) {
      expect(file).toContain(`\n${text}\n`);
    }
    expect(file).toContain('Copyright (c) 2019-present, VoidZero Inc. and Vite contributors');
    expect(file).not.toContain('The readme of ships');
  });

  it('names a package of which only a style or another file is in it', async () => {
    addPackage('styled', { LICENSE: 'The text of styled', 'some.css': 'p { color: red; }' });
    addPackage('drawn', { COPYING: 'The text of drawn' });
    // Above the size up to which Vite puts a file into the script.
    write('node_modules/drawn/some.png', Buffer.alloc(8192));
    write('own.css', 'body { background: url("./node_modules/drawn/some.png"); }');
    const file = await packagesFile(`import('styled/some.css'); import './own.css';`, []);
    expect(named(file)).toEqual(expect.arrayContaining(['styled 1.2.3: MIT', 'drawn 1.2.3: MIT']));
  });

  it('takes the listed text for a package that ships none, and says where it is from', async () => {
    addPackage('bare', {});
    const file = await packagesFile(use('bare'), [LISTED]);
    expect(named(file)).toContain('bare 1.2.3: MIT');
    expect(file).toContain(
      'This one is from https://example.org/bare/LICENSE\n\nThe text of bare\n',
    );
  });

  it.each([
    ['ships no licence text', {}, {}, []],
    ['declares no licence', { LICENSE: 'The text of bare' }, { license: undefined }, []],
    ['ships a licence text, so the listed one can go', { LICENSE: 'Its text' }, {}, [LISTED]],
    ['is listed under MIT', {}, { license: 'BUSL-1.1' }, [LISTED]],
  ])('stops the build when a package %s', async (problem, files, manifest, listed) => {
    addPackage('bare', files, manifest);
    await expect(packagesFile(use('bare'), listed)).rejects.toThrow(problem);
  });

  it('stops the build when a listed package is not in it', async () => {
    await expect(packagesFile('console.log(1);', [LISTED])).rejects.toThrow(
      'bare is listed and not in the bundle',
    );
  });

  it('sees every style, as none of the web imports another, which Vite would put in unseen', () => {
    const src = join(import.meta.dirname, '../src');
    const styles = globSync('**/*.css', { cwd: src });
    expect(styles.length).toBeGreaterThan(10);
    expect(
      styles.filter((path) => readFileSync(join(src, path), 'utf8').includes('@import')),
    ).toEqual([]);
  });

  it('stops the build when a build tool that it does not know adds code of its own', async () => {
    const tool: Plugin = {
      name: 'tool',
      resolveId: (id) => (id === 'tool/helper' ? '\0tool/helper.js' : undefined),
      load: (id) => (id === '\0tool/helper.js' ? `export const text = 'code';` : undefined),
    };
    await expect(packagesFile(use('tool/helper'), [], [tool])).rejects.toThrow(
      'No package is known for "\\u0000tool/helper.js"',
    );
  });
});
