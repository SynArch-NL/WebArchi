// Generates the metamodel from the Archi source in archi-master/: the TypeScript tables in
// packages/core/src/generated/ and the Turtle assets in packages/semantic-install/assets/generated/.
//
//   node scripts/generate-metamodel.mjs           write the generated files
//   node scripts/generate-metamodel.mjs --check   fail if a generated file is not current

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GENERATED_DIRS, generateAll } from './lib/generate.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

/** Files in the generated directories that the generator no longer produces. */
function staleFiles(/** @type {Set<string>} */ expected) {
  return GENERATED_DIRS.flatMap((dir) =>
    existsSync(join(REPO_ROOT, dir))
      ? readdirSync(join(REPO_ROOT, dir)).map((file) => `${dir}/${file}`)
      : [],
  ).filter((path) => !expected.has(path));
}

try {
  const { metamodel, outputs } = await generateAll(REPO_ROOT);
  const stale = staleFiles(new Set(outputs.map((output) => output.path)));

  if (check) {
    const outdated = outputs
      .filter(({ path, content }) => {
        const file = join(REPO_ROOT, path);
        return !existsSync(file) || readFileSync(file, 'utf8') !== content;
      })
      .map(({ path }) => path);
    if (outdated.length > 0 || stale.length > 0) {
      console.error(
        `Generated files are not current with archi-master: ${[...outdated, ...stale].join(', ')}. ` +
          'Run "pnpm generate:metamodel".',
      );
      process.exitCode = 1;
    } else {
      console.log(
        `${outputs.length} generated files are current (Archi ${metamodel.archiCommit}).`,
      );
    }
  } else {
    for (const { path, content } of outputs) {
      mkdirSync(dirname(join(REPO_ROOT, path)), { recursive: true });
      writeFileSync(join(REPO_ROOT, path), content);
    }
    for (const path of stale) {
      rmSync(join(REPO_ROOT, path));
    }
    console.log(
      `Wrote ${outputs.map((output) => output.path).join(', ')}: ` +
        `${metamodel.elementTypes.length} element types, ` +
        `${metamodel.relationshipTypes.length} relationship types, ` +
        `${metamodel.relationshipMatrix.sources.length} matrix sources, ` +
        `${metamodel.viewpoints.list.length} viewpoints (Archi ${metamodel.archiCommit}).`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
