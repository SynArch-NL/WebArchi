// The licences of the packages whose code is in the web's bundle (#666, ADR-0023): the build writes
// them into a file that the web serves, and fails on a package without a licence text. Vite's own
// `build.license` was no fit: it writes a package without a text as one with it, passes over the code
// that the build adds itself, and takes one file of a package that ships more.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { normalizePath, type Plugin } from 'vite';

import { LISTED, type ListedLicence } from './listed.ts';

/** The file in the build's output, which the web serves under this path. */
export const PACKAGES_FILE = 'licences/packages.txt';

/** The licence texts and notices in the root of a package: `LICENSE-MIT.txt`, `COPYING`, `NOTICE`. */
const LICENCE_FILE = /licen[cs]e|^copying|^notice/i;

const RULE = '='.repeat(80);

const INTRODUCTION = `The packages in WebArchi's web

The scripts and styles that WebArchi's web gives a browser hold code of the packages below. Each is
named with its version, the licence that it declares, and the licence texts and notices that it
ships. The build of the web writes this file from what it puts into them.

WebArchi itself is licensed under AGPL-3.0-only (LICENSE, beside this file). The works that its own
code and icons derive from are in THIRD_PARTY_NOTICES.md, beside it too.
`;

const viteManifest = createRequire(import.meta.url).resolve('vite/package.json');
/** The packages of the build that add code of their own, which has no file: `\0vite/preload-helper.js`. */
const BUILD_TOOLS = new Map([
  ['vite', dirname(viteManifest)],
  ['rolldown', dirname(createRequire(viteManifest).resolve('rolldown/package.json'))],
]);

/** The folder of the package that a module or a file is from; none for the code of this repository. */
function packageFolder(id: string): string | undefined {
  if (id.startsWith('\0')) {
    const folder = BUILD_TOOLS.get(id.slice(1).split('/')[0] ?? '');
    if (folder === undefined) {
      throw new Error(`No package is known for ${JSON.stringify(id)}: name it in BUILD_TOOLS`);
    }
    return folder;
  }
  return /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id)?.[0];
}

/** What the file says of a package, or what is wrong with it. */
function entryOf(folder: string, listed: readonly ListedLicence[]) {
  const { name, version, license } = JSON.parse(
    readFileSync(join(folder, 'package.json'), 'utf8'),
  ) as { name: string; version: string; license?: unknown };
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENCE_FILE.test(entry.name))
    .map((entry) => readFileSync(join(folder, entry.name), 'utf8').trim())
    .filter((text) => text !== '');
  const own = listed.find(({ packages }) => packages.includes(name));
  const problems = [
    typeof license !== 'string' && 'declares no licence',
    texts.length === 0 && own === undefined && 'ships no licence text, and none is listed',
    texts.length > 0 && own !== undefined && 'ships a licence text, so the listed one can go',
    own !== undefined && own.licence !== license && `is listed under ${own.licence}`,
  ].filter((problem) => problem !== false);
  if (own !== undefined) {
    texts.push(`The package ships no licence text. This one is from ${own.source}\n\n${own.text}`);
  }
  const heading = `${name} ${version}\nLicence: ${String(license)}`;
  return {
    name,
    problems: problems.map((problem) => `${name} ${version} (${String(license)}) ${problem}`),
    text: [RULE, heading, RULE, '', texts.map((text) => text.trim()).join('\n\n---\n\n')].join(
      '\n',
    ),
  };
}

/** Writes the licences of the packages in the bundle into `PACKAGES_FILE`. */
export function bundledLicences(listed: readonly ListedLicence[] = LISTED): Plugin {
  return {
    name: 'webarchi:bundled-licences',
    apply: 'build',
    generateBundle(_options, bundle) {
      const { root } = this.environment.config;
      const ids = Object.values(bundle).flatMap((file) =>
        file.type === 'chunk'
          ? file.moduleIds
          : file.originalFileNames.map((name) => normalizePath(resolve(root, name))),
      );
      const folders = new Set(ids.map(packageFolder).filter((folder) => folder !== undefined));
      const packages = [...folders]
        .map((folder) => entryOf(folder, listed))
        .sort((a, b) => (a.name < b.name ? -1 : 1));
      const bundled = new Set(packages.map(({ name }) => name));
      const problems = [
        ...packages.flatMap((found) => found.problems),
        ...listed
          .flatMap((entry) => entry.packages)
          .filter((name) => !bundled.has(name))
          .map((name) => `${name} is listed and not in the bundle`),
      ];
      if (problems.length > 0) {
        this.error(
          `The licences of the bundle (apps/web/licences/listed.ts):\n- ${problems.join('\n- ')}`,
        );
      }
      this.emitFile({
        type: 'asset',
        fileName: PACKAGES_FILE,
        source: `${[INTRODUCTION, ...packages.map(({ text }) => text)].join('\n')}\n`,
      });
    },
  };
}
