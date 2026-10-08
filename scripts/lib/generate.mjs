// Runs the whole metamodel generator: reads the Archi sources once and renders every output.

import { join } from 'node:path';

import { buildMetamodel, readArchiSources } from './archi-metamodel.mjs';
import { TURTLE_ASSET_DIR, renderTurtleAssets } from './metamodel-turtle.mjs';
import { METAMODEL_MODULE_PATH, formatMetamodelModule } from './metamodel-typescript.mjs';
import { MODEL_TYPES_MODULE_PATH, formatModelTypesModule } from './model-types-typescript.mjs';
import { renderModellingAssets } from './modelling-turtle.mjs';
import { RDF_MAPPING_MODULE_PATH, formatRdfMappingModule } from './rdf-mapping-typescript.mjs';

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
  ];
  return { metamodel, outputs };
}
