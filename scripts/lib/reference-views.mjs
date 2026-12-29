// The views of the reference models as the app-api answers them, without a stack (#388): each model
// is mapped to triples and stored in the Trilibre in memory that the app-api's own tests use, and
// the app-api's reader answers the view, the model, and the images from it. So what is drawn has
// gone through the import's mapping and the read of the view, as in the product.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHealthyDataClient } from '../../apps/app-api/src/healthydata/client.ts';
import { imageContentType } from '../../apps/app-api/src/models/image-types.ts';
import { createModelReader } from '../../apps/app-api/src/models/reader.ts';
import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { imageFormat, imageSize } from '../../packages/core/src/index.ts';
import { memoryHealthyData } from '../../packages/healthydata-client/testing/index.ts';
import { modelToTriples } from '../../packages/model-rdf/src/index.ts';
import { sceneConceptsOf, viewImagePaths } from '../../packages/notation/src/index.ts';
import { allImages, REFERENCE_MODELS } from './archi-images.mjs';
import { REPO_ROOT } from './healthydata.mjs';

/** @typedef {import('../../packages/notation/src/index.ts').SceneImage} SceneImage */
/** @typedef {import('../../packages/notation/src/index.ts').ViewInput} ViewInput */
/** @typedef {import('../../tests/gui/compare/types.ts').ReferenceView} ReferenceView */

const BASE_IRI = 'https://synarch.nl/id/';

/**
 * Every view of every reference model that Archi drew an image of.
 * @returns {AsyncGenerator<ReferenceView>}
 */
export async function* referenceViews() {
  for (const [name, file] of Object.entries(REFERENCE_MODELS)) {
    const loaded = loadArchimateFile(readFileSync(join(REPO_ROOT, file)));
    const healthyData = memoryHealthyData(
      modelToTriples(loaded.model, { baseIri: BASE_IRI, modelId: name, images: loaded.images }),
    );
    const reader = createModelReader({
      client: createHealthyDataClient({
        baseUrl: new URL('http://healthydata.test'),
        timeoutMs: 10_000,
        fetch: healthyData.fetch,
      }),
      baseIri: BASE_IRI,
    });
    const model = await reader.model(name);
    for (const image of allImages()[name] ?? []) {
      const id = image.replace(/\.png$/, '');
      const content = await reader.view(name, id);
      const view = /** @type {ViewInput} */ (/** @type {unknown} */ (content.view));
      /** @type {[string, SceneImage][]} */
      const images = [];
      for (const path of viewImagePaths(view, sceneConceptsOf(content))) {
        const { bytes } = await reader.image(name, path);
        const format = imageFormat(bytes);
        const size = imageSize(bytes, format);
        if (size !== undefined) {
          const type = imageContentType(path, bytes, format);
          const href = `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
          images.push([path, { href, ...size }]);
        }
      }
      yield { key: `${name}/${id}`, name: String(content.view.name), view, content, model, images };
    }
  }
}
