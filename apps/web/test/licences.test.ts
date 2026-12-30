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

import type { CopiedCode, ListedLicence } from '../licences/listed.ts';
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
async function packagesFile(
  main: string,
  listed: readonly ListedLicence[],
  { copied = [], more = [] }: { copied?: readonly CopiedCode[]; more?: Plugin[] } = {},
) {
  write('main.js', main);
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [bundledLicences(listed, copied), ...more],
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

const COPIED: CopiedCode = {
  packages: ['ships'],
  code: 'a function of another project',
  source: 'https://example.org/another/LICENSE',
  text: 'The text of another',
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

  it('takes the listed licence for a package that declares none, beside the text that it ships', async () => {
    addPackage('bare', { LICENSE: 'Its text' }, { license: undefined });
    const file = await packagesFile(use('bare'), [LISTED]);
    expect(named(file)).toContain('bare 1.2.3: MIT');
    expect(file).toContain('\nIts text\n');
    expect(file).toContain(
      'The package declares no licence. This one is from https://example.org/',
    );
  });

  it('names a package in each version that is in it', async () => {
    addPackage('ships', { LICENSE: 'The text of 1' });
    addPackage('holds', { LICENSE: 'The text of holds' });
    addPackage(
      'holds/node_modules/ships',
      { LICENSE: 'The text of 2' },
      { name: 'ships', version: '2.0.0' },
    );
    write('node_modules/holds/index.js', `export { text } from 'ships';`);
    const file = await packagesFile(use('ships', 'holds'), []);
    expect(named(file)).toEqual(expect.arrayContaining(['ships 1.2.3: MIT', 'ships 2.0.0: MIT']));
    expect(file).toContain('\nThe text of 1\n');
    expect(file).toContain('\nThe text of 2\n');
  });

  it('gives the notice of code that a package copied, beside its own text', async () => {
    addPackage('ships', { LICENSE: 'The text of ships' });
    const file = await packagesFile(use('ships'), [], { copied: [COPIED] });
    expect(file).toContain(
      '\nThe text of ships\n\n---\n\nThe package holds a function of another project. The licence ' +
        'of that code is from https://example.org/another/LICENSE\n\nThe text of another\n',
    );
    // The code is looked for again when the package goes.
    await expect(packagesFile('console.log(1);', [], { copied: [COPIED] })).rejects.toThrow(
      'ships is listed and not in the bundle',
    );
  });

  it.each([
    ['ships no licence text', {}, {}, []],
    ['ships no licence text', { LICENSE: ' \n' }, {}, []],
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

  // Vite puts the code of these in without a module of the bundle, so the plugin does not see it: a style
  // that imports another or takes its classes, a small file that a style or a script names, and a worker.
  it('sees what the web puts in, which goes none of the ways known to pass unseen', () => {
    const web = join(import.meta.dirname, '..');
    const { dependencies } = JSON.parse(readFileSync(join(web, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const own = Object.keys(dependencies).filter((name) => name.startsWith('@webarchi/'));
    const sources = [web, ...own.map((name) => join(web, '../../packages', name.slice(10)))];
    const holding = (files: string, way: RegExp) => {
      const paths = sources.flatMap((folder) =>
        globSync(`src/**/*.${files}`, { cwd: folder }).map((path) => join(folder, path)),
      );
      expect(paths.length).toBeGreaterThan(10);
      return paths.filter((path) => way.test(readFileSync(path, 'utf8')));
    };
    expect(holding('css', /@import|url\(|image-set\(|composes:[^;]*\bfrom\b/)).toEqual([]);
    expect(
      holding(
        '{ts,tsx}',
        /new (?:Shared)?Worker\(|[?&](?:shared)?worker\b|new URL\([^;]*import\.meta\.url/,
      ),
    ).toEqual([]);
  });

  it('stops the build when a build tool that it does not know adds code of its own', async () => {
    const tool: Plugin = {
      name: 'tool',
      resolveId: (id) => (id === 'tool/helper' ? '\0tool/helper.js' : undefined),
      load: (id) => (id === '\0tool/helper.js' ? `export const text = 'code';` : undefined),
    };
    await expect(packagesFile(use('tool/helper'), [], { more: [tool] })).rejects.toThrow(
      'No package is known for "\\u0000tool/helper.js": name tool in BUILD_TOOLS',
    );
  });
});
