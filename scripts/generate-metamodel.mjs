// Generates packages/core/src/generated/metamodel.ts from the Archi source in archi-master/.
//
//   node scripts/generate-metamodel.mjs           write the generated module
//   node scripts/generate-metamodel.mjs --check   fail if the generated module is not current

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildMetamodel, readArchiSources } from './lib/archi-metamodel.mjs';
import { METAMODEL_MODULE_PATH, formatMetamodelModule } from './lib/metamodel-typescript.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const check = process.argv.includes('--check');
const target = join(REPO_ROOT, METAMODEL_MODULE_PATH);

try {
  const metamodel = buildMetamodel(readArchiSources(REPO_ROOT));
  const generated = await formatMetamodelModule(metamodel, target);

  if (check) {
    let current = '';
    try {
      current = readFileSync(target, 'utf8');
    } catch {
      // A missing module is reported as not current below.
    }
    if (current !== generated) {
      console.error(
        `${METAMODEL_MODULE_PATH} is not current with archi-master. Run "pnpm generate:metamodel".`,
      );
      process.exitCode = 1;
    } else {
      console.log(`${METAMODEL_MODULE_PATH} is current (Archi ${metamodel.archiCommit}).`);
    }
  } else {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, generated);
    console.log(
      `Wrote ${METAMODEL_MODULE_PATH}: ${metamodel.elementTypes.length} element types, ` +
        `${metamodel.relationshipTypes.length} relationship types, ` +
        `${metamodel.relationshipMatrix.sources.length} matrix sources, ` +
        `${metamodel.viewpoints.list.length} viewpoints (Archi ${metamodel.archiCommit}).`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
