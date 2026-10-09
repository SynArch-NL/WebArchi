// Runs the whole metamodel generator: reads the Archi sources once and renders every output.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ARCHI_DIR, buildMetamodel, readArchiSources } from './archi-metamodel.mjs';
import { TURTLE_ASSET_DIR, renderTurtleAssets } from './metamodel-turtle.mjs';
import { METAMODEL_MODULE_PATH, formatMetamodelModule } from './metamodel-typescript.mjs';
import { MODEL_TYPES_MODULE_PATH, formatModelTypesModule } from './model-types-typescript.mjs';
import { renderModellingAssets } from './modelling-turtle.mjs';
import { RDF_MAPPING_MODULE_PATH, formatRdfMappingModule } from './rdf-mapping-typescript.mjs';

/**
 * The example model of the installation profile `demo` (Archisurance, as Archi's tests ship it),
 * relative to the Archi source, and its copy among the generated assets.
 */
export const DEMO_MODEL_SOURCE =
  'tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate';
export const DEMO_MODEL_ASSET = `${TURTLE_ASSET_DIR}/Archisurance.archimate`;

/** Directories whose files are all generated, relative to the repository root. */
export const GENERATED_DIRS = ['packages/core/src/generated', TURTLE_ASSET_DIR];

/**
 * @param {string} repoRoot
 * @returns {Promise<{ metamodel: import('./archi-metamodel.mjs').Metamodel, outputs: { path: string, content: string }[] }>}
 *   the outputs with paths relative to the repository root, in a fixed order
 */
export async function generateAll(repoRoot) {
  const metamodel = buildMetamodel(readArchiSources(repoRoot));
  const outputs = [
    {
      path: METAMODEL_MODULE_PATH,
      content: await formatMetamodelModule(metamodel, join(repoRoot, METAMODEL_MODULE_PATH)),
    },
    {
      path: MODEL_TYPES_MODULE_PATH,
      content: await formatModelTypesModule(metamodel, join(repoRoot, MODEL_TYPES_MODULE_PATH)),
    },
    {
      path: RDF_MAPPING_MODULE_PATH,
      content: await formatRdfMappingModule(metamodel, join(repoRoot, RDF_MAPPING_MODULE_PATH)),
    },
    ...Object.entries({
      ...renderTurtleAssets(metamodel),
      ...renderModellingAssets(metamodel),
    }).map(([file, content]) => ({
      path: `${TURTLE_ASSET_DIR}/${file}`,
      content,
    })),
    {
      // With LF line ends, as the repository stores text; XML reads both the same.
      path: DEMO_MODEL_ASSET,
      content: readFileSync(join(repoRoot, ARCHI_DIR, DEMO_MODEL_SOURCE), 'utf8').replace(
        /\r\n/g,
        '\n',
      ),
    },
  ];
  return { metamodel, outputs };
}
