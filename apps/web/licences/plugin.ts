// The licences of the packages whose code is in the web's bundle (#666, ADR-0023): the build writes
// them into a file that the web serves, and fails on a package without a licence text. Vite's own
// `build.license` was no fit: it writes a package without a text as one with it, passes over the code
// that the build adds itself, and takes one file of a package that ships more.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { normalizePath, type Plugin } from 'vite';

import { COPIED, type CopiedCode, LISTED, type ListedLicence } from './listed.ts';

/** The file in the build's output, which the web serves under this path. */
export const PACKAGES_FILE = 'licences/packages.txt';

/** The licence texts and notices in the root of a package: `LICENSE-MIT.txt`, `COPYING`, `NOTICE`. */
const LICENCE_FILE = /licen[cs]e|^copying|^notice/i;

const RULE = '='.repeat(80);

const INTRODUCTION = `The packages in WebArchi's web

The scripts and styles that WebArchi's web gives a browser hold code of the packages below. Each is
named with its version, the licence that it declares, the licence texts and notices that it ships,
and those of code that it holds from another project. The build of the web writes this file from what
it puts into them.

WebArchi itself is licensed under AGPL-3.0-only (LICENSE, beside this file). The works that its own
code and icons derive from are in THIRD_PARTY_NOTICES.md, beside it too.
`;

const viteManifest = createRequire(import.meta.url).resolve('vite/package.json');
/**
 * The packages of the build that add code of their own, which has no file: `\0vite/preload-helper.js`, or
 * with the version in its name, `\0@oxc-project+runtime@0.156.0/helpers/esm/usingCtx.js`.
 */
const BUILD_TOOLS = new Map([
  ['vite', dirname(viteManifest)],
  ['rolldown', dirname(createRequire(viteManifest).resolve('rolldown/package.json'))],
]);

/** The folder of the package that a module or a file is from; none for the code of this repository. */
function packageFolder(id: string): string | undefined {
  if (id.startsWith('\0')) {
    const tool = (id.slice(1).split('/')[0] ?? '').replace(/(?<=.)@.*$/, '');
    const folder = BUILD_TOOLS.get(tool);
    if (folder === undefined) {
      throw new Error(`No package is known for ${JSON.stringify(id)}: name ${tool} in BUILD_TOOLS`);
    }
    return folder;
  }
  return /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id)?.[0];
}

/** What the file says of a package, or what is wrong with it. */
function entryOf(folder: string, listed: readonly ListedLicence[], copied: readonly CopiedCode[]) {
  const { name, version, license } = JSON.parse(
    readFileSync(join(folder, 'package.json'), 'utf8'),
  ) as { name: string; version: string; license?: unknown };
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENCE_FILE.test(entry.name))
    .map((entry) => readFileSync(join(folder, entry.name), 'utf8').trim())
    .filter((text) => text !== '');
  const own = listed.find(({ packages }) => packages.includes(name));
  const declared = typeof license === 'string' ? license : undefined;
  const missing = [
    ...(declared === undefined ? ['declares no licence'] : []),
    ...(texts.length === 0 ? ['ships no licence text'] : []),
  ];
  const problems =
    own === undefined
      ? missing.map((what) => `${what}, and none is listed`)
      : [
          ...(missing.length === 0 ? ['ships a licence text, so the listed one can go'] : []),
          ...(own.licence === (declared ?? own.licence) ? [] : [`is listed under ${own.licence}`]),
        ];
  if (own !== undefined) {
    texts.push(
      `The package ${missing.join(' and ')}. This one is from ${own.source}\n\n${own.text}`,
    );
  }
  for (const { code, source, text } of copied.filter((part) => part.packages.includes(name))) {
    texts.push(`The package holds ${code}. The licence of that code is from ${source}\n\n${text}`);
  }
  const licence = declared ?? own?.licence ?? 'none declared';
  const heading = `${name} ${version}\nLicence: ${licence}`;
  return {
    name,
    problems: problems.map((problem) => `${name} ${version} (${licence}) ${problem}`),
    text: [RULE, heading, RULE, '', texts.map((text) => text.trim()).join('\n\n---\n\n')].join(
      '\n',
    ),
  };
}

/** Writes the licences of the packages in the bundle into `PACKAGES_FILE`. */
export function bundledLicences(
  listed: readonly ListedLicence[] = LISTED,
  copied: readonly CopiedCode[] = COPIED,
): Plugin {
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
        .map((folder) => entryOf(folder, listed, copied))
        .sort((a, b) => (a.name < b.name ? -1 : 1));
      const bundled = new Set(packages.map(({ name }) => name));
      const problems = [
        ...packages.flatMap((found) => found.problems),
        ...[...listed, ...copied]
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
