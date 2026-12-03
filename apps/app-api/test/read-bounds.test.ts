// The HealthyData calls of the read routes that came after the first route table of ADR-0011: the
// image of a view, the two label previews, the images, the specializations, and the use of the
// property keys, each counted against its row of that table, as reader.test.ts counts the others.
// Over HealthyData in memory at the level of HTTP; Archisurance has no images, specializations, or
// label expressions, the kitchen sink has all three.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createModel, isSubtypeOf, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { modelToTriples } from '@webarchi/model-rdf';
import { sceneConceptsOf, viewImagePaths, type ViewInput } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { currentCallLog, withCallLog } from '../src/healthydata/call-log.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { READ_CHECK_CALLS, createModelReader } from '../src/models/reader.ts';
import { viewSvg } from '../src/models/view-image.ts';
import { memoryHealthyData } from './memory-healthydata.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const KITCHEN_SINK = new URL(
  '../../../packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
  import.meta.url,
);
const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

/** An expression of a folder that reaches the properties and the model. */
const FOLDER_EXPRESSION = '${property:owner} $model{name}';
/** An expression of a component that reaches everything a label of a view can read. */
const COMPONENT_EXPRESSION =
  '${property:owner} $model{name} $mfolder{name} $vfolder{name} $connection:source{name}';

type Fields = Readonly<Record<string, unknown>>;
const fieldsOf = (object: unknown): Fields =>
  typeof object === 'object' && object !== null ? (object as Fields) : {};
const str = (object: unknown, name: string): string => {
  const value = fieldsOf(object)[name];
  return typeof value === 'string' ? value : '';
};
const list = (object: unknown, name: string): ModelObject[] => {
  const value = fieldsOf(object)[name];
  return Array.isArray(value) ? (value as ModelObject[]) : [];
};

function readerOver(
  models: readonly (readonly [string, ArchimateModel, ReadonlyMap<string, Uint8Array>?])[],
) {
  const healthyData = memoryHealthyData(
    models.flatMap(([modelId, model, images]) =>
      modelToTriples(model, {
        baseIri: BASE_IRI,
        modelId,
        ...(images === undefined ? {} : { images }),
      }),
    ),
  );
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
  });
  return createModelReader({ client, baseIri: BASE_IRI });
}

/** Runs a read in a call log, as a request does, and gives its result and number of calls. */
function counted<T>(run: () => Promise<T>): Promise<{ result: T; calls: number }> {
  return withCallLog(async () => {
    const log = currentCallLog();
    const result = await run();
    return { result, calls: log?.count ?? Number.NaN };
  });
}

/** The folders and views of a model, and the components of every view. */
function contentsOf(model: ArchimateModel) {
  const folders: ModelObject[] = [];
  const views: ModelObject[] = [];
  const visit = (folder: ModelObject) => {
    folders.push(folder);
    list(folder, 'folders').forEach(visit);
    views.push(
      ...list(folder, 'elements').filter((item) => isSubtypeOf(item.eClass, 'DiagramModel')),
    );
  };
  model.folders.forEach(visit);
  const componentsOf = (container: ModelObject): ModelObject[] =>
    [...list(container, 'children'), ...list(container, 'sourceConnections')].flatMap(
      (component) => [component, ...componentsOf(component)],
    );
  return { folders, views, componentsOf };
}

const archisurance = (): ArchimateModel =>
  loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const kitchenSink = loadArchimateFile(new Uint8Array(readFileSync(KITCHEN_SINK)));

describe('the HealthyData calls of the read routes added after the first route table', () => {
  let next = 0;
  const empty = createModel('Empty', { newId: () => `id-${String(++next)}` });
  const reader = readerOver([
    ['m1', archisurance()],
    ['k1', kitchenSink.model, kitchenSink.images],
    ['e1', empty],
  ]);
  const archisuranceContents = contentsOf(archisurance());
  const kitchenSinkContents = contentsOf(kitchenSink.model);

  it('reads the images of a model in 2 calls, also when it has none', async () => {
    const withImages = await counted(() => reader.images('k1'));
    expect(withImages.result.items).toHaveLength(kitchenSink.images.size);
    // The images, then the objects that show them.
    expect(withImages.calls).toBe(2 + READ_CHECK_CALLS);
    // No image: the search, and one call to tell a missing model from a model without images.
    const without = await counted(() => reader.images('m1'));
    expect(without.result.items).toEqual([]);
    expect(without.calls).toBe(2 + READ_CHECK_CALLS);
  });

  it('reads the specializations of a model in 3 calls, and in 2 when it has none', async () => {
    const withProfiles = await counted(() => reader.profiles('k1'));
    expect(withProfiles.result.items.length).toBeGreaterThan(0);
    // The specializations, then their features and the concepts that have them, in parallel.
    expect(withProfiles.calls).toBe(3 + READ_CHECK_CALLS);
    const without = await counted(() => reader.profiles('m1'));
    expect(without.result.items).toEqual([]);
    expect(without.calls).toBe(2 + READ_CHECK_CALLS);
  });

  it('reads the use of the property keys in 1 call, and in 2 when the model has no property', async () => {
    const used = await counted(() => reader.propertyKeyUsage('k1'));
    expect(used.result.items.length).toBeGreaterThan(0);
    expect(used.calls).toBe(1 + READ_CHECK_CALLS);
    const none = await counted(() => reader.propertyKeyUsage('e1'));
    expect(none.result.items).toEqual([]);
    expect(none.calls).toBe(2 + READ_CHECK_CALLS);
  });

  it("previews a folder's label in 3 calls, and up to 3 more with an expression", async () => {
    let previewed = 0;
    for (const folder of archisuranceContents.folders) {
      const id = str(folder, 'id');
      const plain = await counted(() => reader.folderLabelPreview('m1', id, ''));
      // The folder's own triples, its contents, and the specializations.
      expect(plain.calls, id).toBe(3 + READ_CHECK_CALLS);
      const rendered = await counted(() => reader.folderLabelPreview('m1', id, FOLDER_EXPRESSION));
      if (rendered.result.object === undefined) {
        // Nothing below the folder to render.
        expect(rendered.calls, id).toBe(3 + READ_CHECK_CALLS);
      } else {
        // The properties of the item and the folder, the model, and the model's properties.
        expect(rendered.calls, id).toBe(6 + READ_CHECK_CALLS);
        previewed++;
      }
    }
    expect(previewed).toBeGreaterThan(0);
    // A folder that the model lacks: one more call, to tell a missing model.
    await expect(
      counted(() => reader.folderLabelPreview('m1', 'no-such-folder', '')),
    ).rejects.toMatchObject({ code: 'FolderNotFound' });
  });

  it("previews a component's label with the view's reads, and up to 9 more with an expression", async () => {
    const extras: number[] = [];
    for (const view of archisuranceContents.views) {
      const viewId = str(view, 'id');
      const [component] = archisuranceContents.componentsOf(view);
      if (component === undefined) {
        continue;
      }
      // Archisurance has no label expressions: the read of the view renders no label.
      const read = await counted(() => reader.view('m1', viewId));
      const plain = await counted(() =>
        reader.labelPreview('m1', viewId, str(component, 'id'), ''),
      );
      expect(plain.calls, viewId).toBe(read.calls);
      const rendered = await counted(() =>
        reader.labelPreview('m1', viewId, str(component, 'id'), COMPONENT_EXPRESSION),
      );
      extras.push(rendered.calls - read.calls);
    }
    expect(extras.length).toBeGreaterThan(0);
    expect(Math.min(...extras)).toBeGreaterThanOrEqual(0);
    // The properties of the concepts; the model, its properties, the folders, and the
    // relationships from and to the concepts; their other ends; the properties of the folders
    // and of those ends. No view of Archisurance holds more than 200 concepts, so no chunks.
    expect(Math.max(...extras)).toBe(9);
  });

  it('draws the image of a view from the reads of the view and the model, plus one per image', async () => {
    let shown = 0;
    for (const view of kitchenSinkContents.views) {
      const viewId = str(view, 'id');
      const content = await counted(() => reader.view('k1', viewId));
      const model = await counted(() => reader.model('k1'));
      const paths = viewImagePaths(
        content.result.view as unknown as ViewInput,
        sceneConceptsOf(content.result),
      );
      shown += paths.length;
      const image = await counted(() => viewSvg(reader, 'k1', viewId));
      // Each read with its own check; an image of the model is one call (two when it is missing).
      expect(image.calls, viewId).toBe(content.calls + model.calls + paths.length);
    }
    expect(shown).toBeGreaterThan(0);
  });
});
