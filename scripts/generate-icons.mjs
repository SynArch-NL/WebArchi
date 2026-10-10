// Generates the icons of the web app from the Archi source in archi-master/: the images that Archi
// shows for each class (scripts/lib/archi-icons.mjs), copied with their @2x variants to
// apps/web/public/icons/, and the module apps/web/src/generated/icons.ts that names them.
//
//   node scripts/generate-icons.mjs           write the generated files
//   node scripts/generate-icons.mjs --check   fail if a generated file is not current

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import { readClassIcons, renderIconsModule } from './lib/archi-icons.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';

const ARCHI_DIR = join(REPO_ROOT, 'archi-master');
const ICONS_DIR = 'apps/web/public/icons';
const MODULE_PATH = 'apps/web/src/generated/icons.ts';
const check = process.argv.includes('--check');

const icons = readClassIcons(ARCHI_DIR);

/** @type {Map<string, Buffer>} every generated file, by its path relative to the repository */
const outputs = new Map();
for (const icon of icons) {
  outputs.set(`${ICONS_DIR}/${icon.file}`, readFileSync(join(ARCHI_DIR, icon.source)));
  if (icon.hidpiSource !== undefined) {
    outputs.set(
      `${ICONS_DIR}/${icon.file.replace(/\.png$/, '@2x.png')}`,
      readFileSync(join(ARCHI_DIR, icon.hidpiSource)),
    );
  }
}
const modulePath = join(REPO_ROOT, MODULE_PATH);
const config = (await resolveConfig(modulePath)) ?? {};
outputs.set(
  MODULE_PATH,
  Buffer.from(await format(renderIconsModule(icons), { ...config, filepath: modulePath })),
);

const present = existsSync(join(REPO_ROOT, ICONS_DIR))
  ? readdirSync(join(REPO_ROOT, ICONS_DIR), { recursive: true, encoding: 'utf8' })
      .map((file) => `${ICONS_DIR}/${file.replaceAll('\\', '/')}`)
      .filter((path) => path.endsWith('.png'))
  : [];
const stale = present.filter((path) => !outputs.has(path));

if (check) {
  const outdated = [...outputs]
    .filter(([path, content]) => {
      const file = join(REPO_ROOT, path);
      return !existsSync(file) || !readFileSync(file).equals(content);
    })
    .map(([path]) => path);
  if (outdated.length > 0 || stale.length > 0) {
    console.error(
      `Generated icons are not current with archi-master: ${[...outdated, ...stale].join(', ')}. ` +
        'Run "pnpm generate:icons".',
    );
    process.exit(1);
  }
  console.log(`Icons are current: ${String(icons.length)} classes.`);
} else {
  for (const path of stale) {
    rmSync(join(REPO_ROOT, path));
  }
  for (const [path, content] of outputs) {
    mkdirSync(dirname(join(REPO_ROOT, path)), { recursive: true });
    writeFileSync(join(REPO_ROOT, path), content);
  }
  console.log(
    `Wrote ${String(outputs.size - 1)} icons of ${String(icons.length)} classes and ${MODULE_PATH}.`,
  );
}
