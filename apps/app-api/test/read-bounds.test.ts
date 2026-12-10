// The HealthyData calls of the read routes of ADR-0011 that reader.test.ts does not count, each
// against its row of the route table: the routes added after the table's first version (the image
// of a view, the two label previews, the images, the specializations, the use of the property
// keys, the find, and the snapshot of a copy), the model library, the search, and what label
// expressions add to a folder, the views of a concept, a view, the search, and the find.
// read-routes.test.ts counts the property keys and values, the versions, and an image through the
// routes, and validation.test.ts the validation. Over HealthyData in memory at the level of HTTP;
// Archisurance has no images, specializations, or label expressions, the kitchen sink has all
// three, and a copy of Archisurance has a label expression on every folder and component.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  createModel,
  createObject,
  isElementType,
  isRelationshipType,
  isSubtypeOf,
  userIri,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';
import { modelToTriples } from '@webarchi/model-rdf';
import { sceneConceptsOf, viewImagePaths, type ViewInput } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { createGrantStore } from '../src/access/grants.ts';
import { currentCallLog, withCallLog } from '../src/healthydata/call-log.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { READ_CHECK_CALLS, createModelReader, type FindCriteria } from '../src/models/reader.ts';
import { viewSvg } from '../src/models/view-image.ts';
import { memoryHealthyData } from '@webarchi/healthydata-client/testing';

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

/**
 * The searches of the classes of the model tree (`treeGroups` of the reader): one per category of
 * elements, one for the elements in none, one per relationship type, the views, and the folders.
 */
const categorised = new Set(ELEMENT_CATEGORIES.flatMap((category) => category.elementTypes));
const CLASS_GROUPS =
  ELEMENT_CATEGORIES.length +
  (ELEMENT_TYPES.some((type) => !categorised.has(type)) ? 1 : 0) +
  RELATIONSHIP_TYPES.length +
  2;

/** A find of the text in names, as the Find/Replace bar asks for it. */
const findOf = (text: string): FindCriteria => ({
  text,
  matchCase: false,
  wholeWord: false,
  folders: true,
  relations: true,
  from: undefined,
  backward: false,
});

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
  return { client, reader: createModelReader({ client, baseIri: BASE_IRI }) };
}

/** Runs a read in a call log, as a request does, and gives its result and number of calls. */
function counted<T>(run: () => Promise<T>): Promise<{ result: T; calls: number }> {
  return withCallLog(async () => {
    const log = currentCallLog();
    const result = await run();
    return { result, calls: log?.count ?? Number.NaN };
  });
}

/** Runs a read that fails in a call log, and gives its error and number of calls. */
function countedFailure(run: () => Promise<unknown>): Promise<{ error: unknown; calls: number }> {
  return withCallLog(async () => {
    const log = currentCallLog();
    try {
      await run();
    } catch (error: unknown) {
      return { error, calls: log?.count ?? Number.NaN };
    }
    throw new Error('The read did not fail');
  });
}

/**
 * The folders, concepts, and views of a model, the number of folders above each of them, and the
 * components of every view.
 */
function contentsOf(model: ArchimateModel) {
  const folders: ModelObject[] = [];
  const concepts: ModelObject[] = [];
  const views: ModelObject[] = [];
  const foldersAbove = new Map<string, number>();
  const visit = (folder: ModelObject, depth: number) => {
    folders.push(folder);
    foldersAbove.set(str(folder, 'id'), depth);
    list(folder, 'folders').forEach((child) => {
      visit(child, depth + 1);
    });
    for (const item of list(folder, 'elements')) {
      foldersAbove.set(str(item, 'id'), depth + 1);
      (isSubtypeOf(item.eClass, 'DiagramModel') ? views : concepts).push(item);
    }
  };
  model.folders.forEach((folder) => {
    visit(folder, 0);
  });
  const componentsOf = (container: ModelObject): ModelObject[] =>
    [...list(container, 'children'), ...list(container, 'sourceConnections')].flatMap(
      (component) => [component, ...componentsOf(component)],
    );
  /** The levels of nested components of a view: 1 for the components on the view itself. */
  const levelsOf = (container: ModelObject): number =>
    Math.max(0, ...list(container, 'children').map((child) => 1 + levelsOf(child)));
  return {
    folders,
    concepts,
    views,
    componentsOf,
    foldersAbove: (id: string) => foldersAbove.get(id) ?? 0,
    depth: Math.max(0, ...views.map(levelsOf)),
  };
}

/** The model with a label expression on every folder and on every component of its views. */
function withLabelExpressions(model: ArchimateModel): ArchimateModel {
  const feature = (value: string) => createObject('Feature', { name: 'labelExpression', value });
  const withFeature = (object: ModelObject, value: string): ModelObject => {
    const features: unknown[] = [
      ...list(object, 'features').filter((item) => str(item, 'name') !== 'labelExpression'),
      feature(value),
    ];
    return { ...object, features } as unknown as ModelObject;
  };
  const component = (object: ModelObject): ModelObject => {
    const fields = fieldsOf(object);
    return {
      ...withFeature(object, COMPONENT_EXPRESSION),
      ...(Array.isArray(fields.children)
        ? { children: list(object, 'children').map(component) }
        : {}),
      ...(Array.isArray(fields.sourceConnections)
        ? { sourceConnections: list(object, 'sourceConnections').map(component) }
        : {}),
    } as ModelObject;
  };
  const folder = (object: ModelObject): ModelObject =>
    ({
      ...withFeature(object, FOLDER_EXPRESSION),
      folders: list(object, 'folders').map(folder),
      elements: list(object, 'elements').map((item) =>
        isSubtypeOf(item.eClass, 'DiagramModel')
          ? ({ ...item, children: list(item, 'children').map(component) } as ModelObject)
          : item,
      ),
    }) as ModelObject;
  return {
    ...model,
    folders: model.folders.map(
      (item) => folder(item as unknown as ModelObject) as unknown as (typeof model.folders)[number],
    ),
  };
}

const archisurance = (): ArchimateModel =>
  loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const kitchenSink = loadArchimateFile(new Uint8Array(readFileSync(KITCHEN_SINK)));

describe('the HealthyData calls of the read routes that reader.test.ts does not count', () => {
  let next = 0;
  const empty = createModel('Empty', { newId: () => `id-${String(++next)}` });
  const { client, reader } = readerOver([
    ['m1', archisurance()],
    ['k1', kitchenSink.model, kitchenSink.images],
    ['e1', empty],
    ['l1', withLabelExpressions(archisurance())],
    // The kitchen sink without the bytes of its images.
    ['k2', kitchenSink.model, new Map()],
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
    const missing = await countedFailure(() =>
      reader.folderLabelPreview('m1', 'no-such-folder', ''),
    );
    expect(missing.error).toMatchObject({ code: 'FolderNotFound' });
    expect(missing.calls).toBe(4 + READ_CHECK_CALLS);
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
      // Each read with its own check; an image of the model is one call.
      expect(image.calls, viewId).toBe(content.calls + model.calls + paths.length);
      // Without the images' bytes: two calls per image, to tell a missing model.
      const content2 = await counted(() => reader.view('k2', viewId));
      const model2 = await counted(() => reader.model('k2'));
      const image2 = await counted(() => viewSvg(reader, 'k2', viewId));
      expect(image2.calls, viewId).toBe(content2.calls + model2.calls + 2 * paths.length);
    }
    expect(shown).toBeGreaterThan(0);
  });

  it('lists the model library in 1 call, and the grants of its caller in 1 more', async () => {
    const store = createModelStore(client, {
      writeTimeoutMs: 1000,
      maxBodyBytes: 1024 * 1024,
      tripleBudget: 1000,
    });
    const library = await counted(() =>
      createModelCatalog({ client, store, baseIri: BASE_IRI }).list(),
    );
    expect(library.result.map((item) => item.id).sort()).toEqual(['e1', 'k1', 'k2', 'l1', 'm1']);
    expect(library.calls).toBe(1);
    // The route reads the caller's grants beside the models (performance plan F8).
    const grants = createGrantStore({ client, store, baseIri: BASE_IRI });
    const granted = await counted(() =>
      grants.grantsOfUser(userIri(BASE_IRI, '0f8fad5b-d9cb-469f-a165-708677289501')),
    );
    expect(granted.result).toEqual([]);
    expect(granted.calls).toBe(1);
  });

  it('searches in one call per class group, plus the specializations, the use of the matches, and the features of the folders', async () => {
    const text = 'customer';
    const matched = archisuranceContents.concepts.filter((concept) =>
      str(concept, 'name').toLowerCase().includes(text),
    );
    const elements = matched.some((concept) => isElementType(concept.eClass)) ? 1 : 0;
    const relationships = matched.some((concept) => isRelationshipType(concept.eClass)) ? 1 : 0;
    expect(elements + relationships).toBeGreaterThan(0);
    expect(archisuranceContents.folders.length).toBeLessThanOrEqual(200);
    const byName = await counted(() => reader.search('m1', { text }));
    expect(byName.result.total).toBeGreaterThanOrEqual(matched.length);
    // The class groups and the specializations at once; then the use of the matching elements and
    // of the matching relationships in views, and the features of the folders. Every end of a
    // matching relationship is in the model tree that the class groups read, so no end is read.
    expect(byName.calls).toBe(CLASS_GROUPS + 1 + elements + relationships + 1 + READ_CHECK_CALLS);
    // A property criterion reads the properties beside the class groups.
    const byProperty = await counted(() =>
      reader.search('m1', { text, in: ['name', 'properties'] }),
    );
    expect(byProperty.calls).toBe(byName.calls + 1);
    // A type filter searches its types and the folders, and the use of the matches.
    const byType = await counted(() => reader.search('m1', { types: ['BusinessActor'] }));
    expect(byType.result.total).toBeGreaterThan(0);
    expect(byType.calls).toBe(2 + 1 + 1 + 1 + READ_CHECK_CALLS);
  });

  it('finds in one call per class group, plus the model, the specializations, and the features of the folders', async () => {
    expect(archisuranceContents.folders.length).toBeLessThanOrEqual(200);
    const found = await counted(() => reader.find('m1', findOf('customer')));
    expect(found.result.total).toBeGreaterThan(0);
    // The model's own triples, the class groups, and the specializations at once; then the
    // features of the folders.
    expect(found.calls).toBe(1 + CLASS_GROUPS + 1 + 1 + READ_CHECK_CALLS);
  });

  it('snapshots a copy in the reads of the view, plus one for what its concepts hold', async () => {
    let copied = 0;
    for (const view of archisuranceContents.views) {
      const viewId = str(view, 'id');
      const components = list(view, 'children').map((component) => str(component, 'id'));
      if (components.length === 0) {
        continue;
      }
      const read = await counted(() => reader.view('m1', viewId));
      const snapshot = await counted(() => reader.snapshot('m1', viewId, components));
      expect(snapshot.result.objects.length, viewId).toBeGreaterThan(0);
      // No view of Archisurance shows more than 200 concepts, so no chunks.
      const concepts = read.result.concepts.length;
      expect(concepts).toBeLessThanOrEqual(200);
      expect(snapshot.calls, viewId).toBe(read.calls + (concepts > 0 ? 1 : 0));
      copied++;
    }
    expect(copied).toBeGreaterThan(0);
  });

  // The time of these tests grows with the model, not with what they check: they read every
  // folder, concept, and view of Archisurance with labels, and every concept and view and the
  // top-level folders again without, and the search of the in-memory HealthyData walks every
  // subject. The views of its 296 concepts take some 2 s alone and more than 5 s on a
  // loaded machine (issue #460). The timeout guards only against a read that never ends; a count
  // above its bound fails whatever the time.
  describe('what label expressions add', { timeout: 60_000 }, () => {
    it('reads a folder in at most 3 more calls', async () => {
      const extras: number[] = [];
      for (const folder of archisuranceContents.folders) {
        const id = str(folder, 'id');
        const labelled = await counted(() => reader.folder('l1', id));
        // Its row: five, plus one per subfolder, plus two per folder above it; up to 3 more.
        expect(labelled.calls, id).toBeLessThanOrEqual(
          5 +
            list(folder, 'folders').length +
            2 * archisuranceContents.foldersAbove(id) +
            3 +
            READ_CHECK_CALLS,
        );
        if (archisuranceContents.foldersAbove(id) === 0) {
          // A top-level folder looks for the expressions of no folder above it, with or without
          // its own: the extra calls are the expression's.
          const plain = await counted(() => reader.folder('m1', id));
          extras.push(labelled.calls - plain.calls);
        }
      }
      expect(Math.max(...extras)).toBe(3);
    });

    it('reads the views of a concept in at most 4 more calls', async () => {
      const extras: number[] = [];
      for (const concept of archisuranceContents.concepts) {
        const id = str(concept, 'id');
        const labelled = await counted(() => reader.conceptViews('l1', id));
        const plain = await counted(() => reader.conceptViews('m1', id));
        const folderLevels = Math.max(
          0,
          ...plain.result.items.map((item) => archisuranceContents.foldersAbove(item.id)),
        );
        // Its row: three, plus one per nesting level, plus two per level of the views' folders;
        // up to 4 more.
        expect(labelled.calls, id).toBeLessThanOrEqual(
          3 + archisuranceContents.depth + 2 * folderLevels + 4 + READ_CHECK_CALLS,
        );
        extras.push(labelled.calls - plain.calls);
      }
      expect(Math.max(...extras)).toBeLessThanOrEqual(4);
      expect(Math.max(...extras)).toBeGreaterThan(0);
    });

    it('reads a view in at most 9 more calls', async () => {
      const extras: number[] = [];
      for (const view of archisuranceContents.views) {
        const viewId = str(view, 'id');
        const labelled = await counted(() => reader.view('l1', viewId));
        const plain = await counted(() => reader.view('m1', viewId));
        expect(labelled.result.concepts.length).toBeLessThanOrEqual(200);
        extras.push(labelled.calls - plain.calls);
      }
      expect(Math.min(...extras)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...extras)).toBe(9);
    });

    it('searches and finds in at most 3 more calls, plus chunks', async () => {
      const searched = await counted(() => reader.search('l1', { text: 'customer' }));
      const plainSearch = await counted(() => reader.search('m1', { text: 'customer' }));
      expect(searched.calls - plainSearch.calls).toBe(3);
      // With a property criterion, the properties that the search read serve the expressions.
      const byProperty = await counted(() =>
        reader.search('l1', { text: 'customer', in: ['name', 'properties'] }),
      );
      const plainByProperty = await counted(() =>
        reader.search('m1', { text: 'customer', in: ['name', 'properties'] }),
      );
      expect(byProperty.calls - plainByProperty.calls).toBe(1);
      // The find renders every concept and view of the tree, whose properties and those of the
      // folders above them are read in chunks of 200, then the model and its properties.
      const { concepts, views, folders } = archisuranceContents;
      const chunked = Math.ceil((concepts.length + views.length + folders.length) / 200);
      expect(chunked).toBeGreaterThan(1);
      const found = await counted(() => reader.find('l1', findOf('customer')));
      const plainFind = await counted(() => reader.find('m1', findOf('customer')));
      expect(found.calls - plainFind.calls).toBeGreaterThan(3);
      expect(found.calls - plainFind.calls).toBeLessThanOrEqual(2 + chunked);
    });
  });
});
