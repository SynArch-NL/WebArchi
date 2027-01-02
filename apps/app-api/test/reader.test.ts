// The read models (ADR-0011) against the in-memory model as the oracle, over HealthyData in memory
// at the level of HTTP, so that the tests count the calls of every route against its bound.
// Archisurance is stored twice (m1 and m2), as on the smoke stack, so that reads stay in their model.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import MarkdownIt from 'markdown-it';
import { buildLargeModel } from '@webarchi/core/testing';
import {
  ACCESS_TYPES,
  LABEL_CUT,
  LABEL_ERROR,
  LABEL_LENGTH,
  RDF_FEATURES,
  RDF_TERMS,
  createModel,
  createObject,
  indexModel,
  isSubtypeOf,
  ancestorFolderExpression,
  labelContext,
  labelExpressionOf,
  normaliseLineBreaks,
  renderLabelExpression,
  relationshipTreeText,
  renderLabel,
  supportsLabelExpression,
  sortTreeNodes,
  treeLabel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';
import {
  archiIdOf,
  modelIri,
  modelToTriples,
  resourceIri,
  triplesToModel,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { currentCallLog, withCallLog } from '../src/healthydata/call-log.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { markdownText } from '../src/models/markdown-text.ts';
import type { TreeNode } from '../src/models/read-contract.ts';
import {
  ModelReadError,
  READ_CHECK_CALLS,
  createModelReader,
  type ModelReader,
} from '../src/models/reader.ts';
import { objectVersion } from '../src/models/versions.ts';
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

type Fields = Readonly<Record<string, unknown>>;
const fieldsOf = (object: unknown): Fields =>
  typeof object === 'object' && object !== null ? (object as Fields) : {};
const str = (object: unknown, name: string): string => {
  const value = fieldsOf(object)[name];
  return typeof value === 'string' ? value : '';
};
const list = (object: unknown, name: string): unknown[] => {
  const value = fieldsOf(object)[name];
  return Array.isArray(value) ? value : [];
};

function readerOver(
  models: readonly (
    | readonly [string, ArchimateModel]
    | readonly [string, ArchimateModel, ReadonlyMap<string, Uint8Array>]
  )[],
  options: {
    readonly latencyMs?: number;
    /** Which stored triples HealthyData keeps, to store a broken model. */
    readonly keep?: (triple: RdfTriple) => boolean;
  } = {},
) {
  const triples: RdfTriple[] = models
    .flatMap(([modelId, model, images]) =>
      modelToTriples(model, {
        baseIri: BASE_IRI,
        modelId,
        ...(images === undefined ? {} : { images }),
      }),
    )
    .filter(options.keep ?? (() => true));
  const healthyData = memoryHealthyData(
    triples,
    options.latencyMs === undefined ? {} : { latencyMs: options.latencyMs },
  );
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
  });
  return { reader: createModelReader({ client, baseIri: BASE_IRI }), triples, healthyData };
}

/** Runs a read in a call log, as a request does, and gives its result and number of calls. */
function counted<T>(run: () => Promise<T>): Promise<{ result: T; calls: number }> {
  return withCallLog(async () => {
    const log = currentCallLog();
    const result = await run();
    return { result, calls: log?.count ?? Number.NaN };
  });
}

/** What the oracle knows of a model: objects by ID, containers, and the views that use concepts. */
function indexOf(model: ArchimateModel) {
  const byId = new Map<string, ModelObject>();
  const parent = new Map<string, string>();
  const viewsOf = new Map<string, Set<string>>();
  const positionOf = new Map<string, number>();
  let depth = 0;
  const visitDiagram = (object: unknown, viewId: string, level: number) => {
    depth = Math.max(depth, level);
    for (const child of list(object, 'children')) {
      const element = str(child, 'archimateElement');
      if (element !== '') {
        viewsOf.set(element, (viewsOf.get(element) ?? new Set()).add(viewId));
      }
      visitDiagram(child, viewId, level + 1);
    }
    for (const connection of list(object, 'sourceConnections')) {
      const relationship = str(connection, 'archimateRelationship');
      if (relationship !== '') {
        viewsOf.set(relationship, (viewsOf.get(relationship) ?? new Set()).add(viewId));
      }
    }
  };
  const visitFolder = (folder: unknown) => {
    list(folder, 'folders').forEach((child, index) => {
      byId.set(str(child, 'id'), child as ModelObject);
      parent.set(str(child, 'id'), str(folder, 'id'));
      positionOf.set(str(child, 'id'), index);
      visitFolder(child);
    });
    list(folder, 'elements').forEach((child, index) => {
      byId.set(str(child, 'id'), child as ModelObject);
      parent.set(str(child, 'id'), str(folder, 'id'));
      positionOf.set(str(child, 'id'), index);
      if (isSubtypeOf((child as ModelObject).eClass, 'DiagramModel')) {
        visitDiagram(child, str(child, 'id'), 1);
      }
    });
  };
  model.folders.forEach((folder, index) => {
    byId.set(folder.id, folder);
    positionOf.set(folder.id, index);
    visitFolder(folder);
  });
  const profiles = new Map(list(model, 'profiles').map((profile) => [str(profile, 'id'), profile]));
  return { byId, parent, viewsOf, positionOf, profiles, depth };
}

type Index = ReturnType<typeof indexOf>;

/** The number of folders above an object. */
function foldersAbove(index: Index, id: string): number {
  let count = 0;
  for (let parent = index.parent.get(id); parent !== undefined; parent = index.parent.get(parent)) {
    count += 1;
  }
  return count;
}

function kindOf(eClass: string): TreeNode['kind'] {
  if (eClass === 'Folder') {
    return 'folder';
  }
  if (isSubtypeOf(eClass, 'DiagramModel')) {
    return 'view';
  }
  return isSubtypeOf(eClass, 'ArchimateRelationship') ? 'relationship' : 'element';
}

const labelOf = (object: unknown) => treeLabel((object as ModelObject).eClass, str(object, 'name'));

/** The node that the oracle expects for an object in the contents of a folder. */
function expectedNode(object: ModelObject, index: Index, inFolder: boolean): TreeNode {
  const kind = kindOf(object.eClass);
  const label = labelOf(object);
  const endLabel = (name: string) => labelOf(index.byId.get(str(object, name)));
  const [primary] = list(object, 'profiles') as string[];
  return {
    id: str(object, 'id'),
    kind,
    type: object.eClass,
    name: str(object, 'name'),
    label,
    text:
      kind === 'relationship'
        ? relationshipTreeText(label, endLabel('source'), endLabel('target'))
        : label,
    ...(kind === 'folder' ? { folderType: str(object, 'type') } : {}),
    ...(primary === undefined
      ? {}
      : { specialization: { id: primary, name: str(index.profiles.get(primary), 'name') } }),
    ...(inFolder && (kind === 'element' || kind === 'relationship')
      ? { usedInViews: index.viewsOf.has(str(object, 'id')) }
      : {}),
    ...(inFolder && kind === 'folder'
      ? {
          hasChildren: list(object, 'folders').length + list(object, 'elements').length > 0,
        }
      : {}),
    ...(object.eClass === 'ArchimateDiagramModel' ? { viewpoint: str(object, 'viewpoint') } : {}),
    ...(kind === 'relationship'
      ? {
          sourceType: index.byId.get(str(object, 'source'))?.eClass ?? '',
          targetType: index.byId.get(str(object, 'target'))?.eClass ?? '',
        }
      : {}),
  };
}

function expectedOrder(objects: readonly ModelObject[], index: Index): TreeNode[] {
  return sortTreeNodes(
    objects.map((object) => ({
      node: expectedNode(object, index, true),
      isFolder: object.eClass === 'Folder',
      isUserFolder: object.eClass === 'Folder' && str(object, 'type') === 'user',
      label: labelOf(object),
      position: index.positionOf.get(str(object, 'id')) ?? 0,
    })),
  ).map((item) => item.node);
}

const archisurance = (): ArchimateModel =>
  loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

describe('the read models over Archisurance', () => {
  const { reader, triples } = readerOver([
    ['m1', archisurance()],
    ['m2', archisurance()],
  ]);
  const model = triplesToModel(triples, modelIri(BASE_IRI, 'm1')).model;
  const index = indexOf(model);
  const concepts = [...index.byId.values()].filter((object) => {
    const kind = kindOf(object.eClass);
    return kind === 'element' || kind === 'relationship';
  });
  const views = [...index.byId.values()].filter((object) => kindOf(object.eClass) === 'view');
  const folders = [...index.byId.values()].filter((object) => object.eClass === 'Folder');

  it('reads the model with its purpose, properties, metadata, and specializations', async () => {
    const { result, calls } = await counted(() => reader.model('m1'));
    expect(result).toMatchObject({
      id: 'm1',
      iri: modelIri(BASE_IRI, 'm1'),
      name: model.name,
      purpose: str(model, 'purpose'),
      properties: list(model, 'properties').map((item) => ({
        key: str(item, 'key'),
        value: str(item, 'value'),
      })),
      metadata: list(fieldsOf(model).metadata, 'entries').map((item) => ({
        key: str(item, 'key'),
        value: str(item, 'value'),
      })),
    });
    expect(result.profiles.map((profile) => profile.id)).toEqual(
      list(model, 'profiles').map((profile) => str(profile, 'id')),
    );
    expect(calls).toBe(2 + READ_CHECK_CALLS);
  });

  it('reads the top-level folders in model order, with whether they have contents', async () => {
    const { result, calls } = await counted(() => reader.tree('m1'));
    expect(result.items).toEqual(
      model.folders.map((folder) => expectedNode(folder as unknown as ModelObject, index, true)),
    );
    expect(calls).toBe(1 + model.folders.length + READ_CHECK_CALLS);
  });

  it('reads every folder with its contents in the order of the model tree', async () => {
    for (const folder of folders) {
      const { result, calls } = await counted(() => reader.folder('m1', str(folder, 'id')));
      expect(result.folder).toEqual({
        id: str(folder, 'id'),
        kind: 'folder',
        type: 'Folder',
        name: str(folder, 'name'),
        label: labelOf(folder),
        text: labelOf(folder),
        folderType: str(folder, 'type'),
        hasChildren: list(folder, 'folders').length + list(folder, 'elements').length > 0,
      });
      const contents = [...list(folder, 'folders'), ...list(folder, 'elements')] as ModelObject[];
      expect(result.items, str(folder, 'name')).toEqual(expectedOrder(contents, index));
      expect(result.documentation, str(folder, 'name')).toBe(str(folder, 'documentation'));
      expect(result.properties, str(folder, 'name')).toEqual(
        list(folder, 'properties').map((property) => ({
          key: str(property, 'key'),
          value: str(property, 'value'),
        })),
      );
      // ADR-0011: five, plus one per subfolder, plus two per folder above it for the label
      // expressions of folders; Archisurance has no folder of over 100 items.
      expect(calls, str(folder, 'name')).toBeLessThanOrEqual(
        5 +
          list(folder, 'folders').length +
          2 * foldersAbove(index, str(folder, 'id')) +
          READ_CHECK_CALLS,
      );
    }
  });

  it('reads every concept with its properties, specializations, and ends', async () => {
    for (const concept of concepts) {
      const id = str(concept, 'id');
      const { result, calls } = await counted(() => reader.concept('m1', id));
      const ref = (endId: string) => {
        const end = index.byId.get(endId);
        return {
          id: endId,
          kind: kindOf(end?.eClass ?? '') === 'relationship' ? 'relationship' : 'element',
          type: end?.eClass,
          name: str(end, 'name'),
          label: labelOf(end),
        };
      };
      const fields = fieldsOf(concept);
      const accessType = ACCESS_TYPES.find((type) => type.value === fields.accessType)?.name;
      const conceptIri = resourceIri(modelIri(BASE_IRI, 'm1'), 'concept', id);
      expect(result, id).toEqual({
        // The hash of the concept's own triples and its properties' (ADR-0014).
        version: objectVersion(
          conceptIri,
          triples.filter(
            (triple) =>
              triple.subject === conceptIri || triple.subject.startsWith(`${conceptIri}/`),
          ),
        ),
        id,
        kind: kindOf(concept.eClass) === 'relationship' ? 'relationship' : 'element',
        type: concept.eClass,
        name: str(concept, 'name'),
        label: labelOf(concept),
        documentation: str(concept, 'documentation'),
        folderId: index.parent.get(id),
        properties: list(concept, 'properties').map((item) => ({
          key: str(item, 'key'),
          value: str(item, 'value'),
        })),
        specializations: (list(concept, 'profiles') as string[]).map((profileId) => ({
          id: profileId,
          name: str(index.profiles.get(profileId), 'name'),
        })),
        ...(str(concept, 'source') === '' ? {} : { source: ref(str(concept, 'source')) }),
        ...(str(concept, 'target') === '' ? {} : { target: ref(str(concept, 'target')) }),
        ...(concept.eClass === 'AccessRelationship'
          ? { accessType: accessType === 'unspecified' ? 'access' : accessType }
          : {}),
        ...(concept.eClass === 'InfluenceRelationship'
          ? { strength: str(concept, 'strength') }
          : {}),
        ...(concept.eClass === 'AssociationRelationship'
          ? { directed: fields.directed === true }
          : {}),
        ...(concept.eClass === 'Junction'
          ? { junctionType: str(concept, 'type') === 'or' ? 'or' : 'and' }
          : {}),
      });
      expect(calls, id).toBeLessThanOrEqual(3 + READ_CHECK_CALLS);
    }
  });

  // A read per concept of Archisurance: as slow as the test above under the load of the full check.
  it('reads the relations of every concept, as Archi collects them', async () => {
    for (const concept of concepts) {
      const id = str(concept, 'id');
      const expected = concepts.filter(
        (other) => str(other, 'source') === id || str(other, 'target') === id,
      );
      const { result, calls } = await counted(() => reader.relations('m1', id));
      expect(result.items.map((item) => item.relationship.id).sort(), id).toEqual(
        expected.map((other) => str(other, 'id')).sort(),
      );
      for (const item of result.items) {
        const relationship = index.byId.get(item.relationship.id);
        expect(item.source.id).toBe(str(relationship, 'source'));
        expect(item.target.id).toBe(str(relationship, 'target'));
        expect(item.direction).toBe(item.source.id === id ? 'outgoing' : 'incoming');
        expect(item.relationship.text).toBe(
          relationshipTreeText(labelOf(relationship), item.source.label, item.target.label),
        );
        expect(item.relationship.usedInViews, item.relationship.id).toBe(
          index.viewsOf.has(item.relationship.id),
        );
      }
      // Two searches, and two more in parallel: the ends of the relationships and their use in
      // views; or, without relationships, whether the concept exists.
      expect(calls, id).toBeLessThanOrEqual(4 + READ_CHECK_CALLS);
    }
  });

  it('tells where every folder, concept, and view is in the tree', async () => {
    const objects = [...index.byId.values()].filter(
      (object) =>
        ['Folder', 'ArchimateDiagramModel', 'SketchModel'].includes(object.eClass) ||
        concepts.includes(object),
    );
    expect(objects.length).toBeGreaterThan(100);
    for (const object of objects) {
      const id = str(object, 'id');
      const path: string[] = [];
      for (let up = index.parent.get(id); up !== undefined; up = index.parent.get(up)) {
        path.unshift(up);
      }
      const { result, calls } = await counted(() => reader.treePath('m1', id));
      expect(result, id).toEqual({ id, kind: kindOf(object.eClass), path });
      // The object, and one read per folder above it.
      expect(calls, id).toBe(1 + path.length + READ_CHECK_CALLS);
    }
    await expect(reader.treePath('m1', 'nope')).rejects.toMatchObject({ code: 'ObjectNotFound' });
    await expect(reader.treePath('nope', 'x')).rejects.toMatchObject({ code: 'ModelNotFound' });
  });

  // One read per concept of Archisurance.
  it('reads the views that use every concept, as Archi finds them', async () => {
    for (const concept of concepts) {
      const id = str(concept, 'id');
      const { result, calls } = await counted(() => reader.conceptViews('m1', id));
      const expected = [...(index.viewsOf.get(id) ?? [])].map((viewId) => {
        const view = index.byId.get(viewId);
        return {
          id: viewId,
          type: view?.eClass,
          name: str(view, 'name'),
          label: labelOf(view),
          ...(view?.eClass === 'ArchimateDiagramModel'
            ? { viewpoint: str(view, 'viewpoint') }
            : {}),
        };
      });
      expect(new Set(result.items), id).toEqual(new Set(expected));
      // Three, plus one per nesting level of the components that refer to the concept, plus two
      // per level of the folders of its views, for their label expressions.
      const folderLevels = Math.max(
        0,
        ...[...(index.viewsOf.get(id) ?? [])].map((viewId) => foldersAbove(index, viewId)),
      );
      expect(calls, id).toBeLessThanOrEqual(3 + index.depth + 2 * folderLevels + READ_CHECK_CALLS);
    }
  });

  /** The levels below the first one that the read of a view searches, from the stored triples. */
  function furtherLevels(model: string, viewId: string): number {
    const contents = new Map<string, string[]>();
    for (const triple of triples) {
      if (triple.predicate === RDF_TERMS.container && triple.object.termType === 'iri') {
        contents.set(triple.object.value, [
          ...(contents.get(triple.object.value) ?? []),
          triple.subject,
        ]);
      }
    }
    let level = contents.get(resourceIri(model, 'view', viewId)) ?? [];
    let searches = 0;
    for (;;) {
      const containers = level.filter((subject) => archiIdOf(model, subject) !== undefined);
      if (containers.length === 0) {
        return searches;
      }
      searches++;
      level = containers.flatMap((container) => contents.get(container) ?? []);
    }
  }

  /**
   * The searches of what a view refers to (performance plan F5, #248): one beside the search of
   * each level after a level that refers to a concept or view not met above it.
   */
  function referenceSearches(model: string, viewId: string): number {
    const contents = new Map<string, string[]>();
    const refers = new Map<string, string[]>();
    const predicates = new Set(
      [
        'DiagramModelArchimateObject.archimateElement',
        'DiagramModelArchimateConnection.archimateRelationship',
        'DiagramModelReference.referencedModel',
      ].map((feature) => {
        const mapping = RDF_FEATURES[feature];
        return mapping !== undefined && 'predicate' in mapping ? mapping.predicate : feature;
      }),
    );
    for (const triple of triples) {
      if (triple.object.termType !== 'iri') {
        continue;
      }
      if (triple.predicate === RDF_TERMS.container) {
        contents.set(triple.object.value, [
          ...(contents.get(triple.object.value) ?? []),
          triple.subject,
        ]);
      } else if (predicates.has(triple.predicate)) {
        refers.set(triple.subject, [...(refers.get(triple.subject) ?? []), triple.object.value]);
      }
    }
    const met = new Set<string>();
    let level = contents.get(resourceIri(model, 'view', viewId)) ?? [];
    let searches = 0;
    while (level.length > 0) {
      const found = level
        .flatMap((subject) => refers.get(subject) ?? [])
        .map((target) => archiIdOf(model, target))
        .filter((id): id is string => id !== undefined && !met.has(id));
      found.forEach((id) => met.add(id));
      searches += found.length > 0 ? 1 : 0;
      level = level
        .filter((subject) => archiIdOf(model, subject) !== undefined)
        .flatMap((container) => contents.get(container) ?? []);
    }
    return searches;
  }

  it('reads every view whole, with the concepts and views it refers to', async () => {
    for (const view of views) {
      const id = str(view, 'id');
      const { result, calls } = await counted(() => reader.view('m1', id));
      expect(result.view, id).toEqual(view);
      const referenced = new Set<string>();
      const collect = (object: unknown) => {
        for (const name of ['archimateElement', 'archimateRelationship', 'referencedModel']) {
          if (str(object, name) !== '') {
            referenced.add(str(object, name));
          }
        }
        list(object, 'children').forEach(collect);
        list(object, 'sourceConnections').forEach(collect);
      };
      collect(view);
      expect(
        [...result.concepts.map((item) => item.id), ...result.views.map((item) => item.id)].sort(),
        id,
      ).toEqual([...referenced].sort());
      // The view, its first level, and the profiles; one search per further level that holds
      // resources with an Archi ID; and one beside it for what each level newly refers to.
      expect(calls, id).toBe(
        3 +
          furtherLevels(modelIri(BASE_IRI, 'm1'), id) +
          referenceSearches(modelIri(BASE_IRI, 'm1'), id) +
          READ_CHECK_CALLS,
      );
    }
  });

  it('keeps each model to its own resources', async () => {
    const [first, second] = await Promise.all([reader.tree('m1'), reader.tree('m2')]);
    expect(second).toEqual(first);
    const folderId = model.folders[0]?.id ?? '';
    expect((await reader.folder('m2', folderId)).items).toEqual(
      (await reader.folder('m1', folderId)).items,
    );
  });

  it('finds names as Archi does, with the folders above each match', async () => {
    const { result } = await counted(() => reader.search('m1', { text: 'customer' }));
    const expected = [...index.byId.values()].filter((object) =>
      str(object, 'name').toLowerCase().includes('customer'),
    );
    expect(result.matches.map((match) => match.id).sort()).toEqual(
      expected.map((object) => str(object, 'id')).sort(),
    );
    for (const match of result.matches) {
      const path: string[] = [];
      for (
        let folder = index.parent.get(match.id);
        folder !== undefined;
        folder = index.parent.get(folder)
      ) {
        path.unshift(folder);
      }
      expect(match.path, match.id).toEqual(path);
      for (const folder of path) {
        expect(result.folders.some((node) => node.id === folder)).toBe(true);
      }
    }
    const caseSensitive = await reader.search('m1', { text: 'customer', matchCase: true });
    expect(caseSensitive.matches.map((match) => match.id).sort()).toEqual(
      expected
        .filter((object) => str(object, 'name').includes('customer'))
        .map((object) => str(object, 'id'))
        .sort(),
    );
  });

  it('answers the matches and their folders in the order of the model tree, depth first', async () => {
    // The order of the whole tree, which the folder reads give as Archi orders it.
    const order: TreeNode[] = [];
    const walk = async (nodes: readonly TreeNode[]) => {
      for (const node of nodes) {
        order.push(node);
        if (node.kind === 'folder') {
          await walk((await reader.folder('m1', node.id)).items);
        }
      }
    };
    await walk((await reader.tree('m1')).items);
    for (const text of ['customer', 'a', 'process']) {
      const result = await reader.search('m1', { text });
      const matched = new Set(result.matches.map((match) => match.id));
      expect(
        result.matches.map((match) => match.id),
        text,
      ).toEqual(order.filter((node) => matched.has(node.id)).map((node) => node.id));
      // The folders above the matches, and the folders that match themselves.
      const shown = new Set([...matched, ...result.matches.flatMap((match) => match.path)]);
      expect(
        result.folders.map((folder) => folder.id),
        text,
      ).toEqual(
        order.filter((node) => node.kind === 'folder' && shown.has(node.id)).map((node) => node.id),
      );
      for (const folder of result.folders) {
        const path: string[] = [];
        for (let up = index.parent.get(folder.id); up !== undefined; up = index.parent.get(up)) {
          path.unshift(up);
        }
        expect(folder.path, folder.id).toEqual(path);
      }
    }
  });

  it('filters on concept types and views without text', async () => {
    const actors = await reader.search('m1', { types: ['BusinessActor'] });
    expect(actors.matches.map((match) => match.id).sort()).toEqual(
      concepts
        .filter((object) => object.eClass === 'BusinessActor')
        .map((object) => str(object, 'id'))
        .sort(),
    );
    const allViews = await reader.search('m1', { views: true });
    expect(allViews.matches.map((match) => match.id).sort()).toEqual(
      views.map((object) => str(object, 'id')).sort(),
    );
  });

  it('answers at most the limit, the first matches, with the count of all of them', async () => {
    const all = await reader.search('m1', { text: 'a' });
    expect(all.total).toBe(all.matches.length);
    const limited = await reader.search('m1', { text: 'a', limit: 3 });
    expect(limited.total).toBe(all.total);
    expect(limited.matches).toEqual(all.matches.slice(0, 3));
    // Only the folders above the matches answered, and those among them.
    const shown = new Set([
      ...limited.matches.filter((match) => match.kind === 'folder').map((match) => match.id),
      ...limited.matches.flatMap((match) => match.path),
    ]);
    expect(limited.folders.map((folder) => folder.id).sort()).toEqual([...shown].sort());
  });

  it('answers the matches after an offset, page by page, each with the folders above them', async () => {
    const all = await reader.search('m1', { text: 'a' });
    // Every page searches the whole model again, so pages of a fixed size would make the test
    // take longer with every match of the model (issue #565). These are always five: four full
    // ones, and a last one of the one to four matches that remain, which is not full.
    expect(all.total).toBeGreaterThan(20);
    const limit = Math.floor((all.total - 1) / 4);
    const pages = [];
    for (let offset = 0; offset < all.total; offset += limit) {
      pages.push(await reader.search('m1', { text: 'a', limit, offset }));
    }
    expect(pages.map((page) => page.matches.length)).toEqual([
      limit,
      limit,
      limit,
      limit,
      all.total - 4 * limit,
    ]);
    expect(pages.flatMap((page) => page.matches)).toEqual(all.matches);
    for (const page of pages) {
      expect(page.total).toBe(all.total);
      const shown = new Set([
        ...page.matches.filter((match) => match.kind === 'folder').map((match) => match.id),
        ...page.matches.flatMap((match) => match.path),
      ]);
      // In the order of the tree, as the folders of the whole answer have them.
      expect(page.folders.map((folder) => folder.id)).toEqual(
        all.folders.map((folder) => folder.id).filter((id) => shown.has(id)),
      );
    }
    // Past the last match, none, with the count of all of them.
    const past = await reader.search('m1', { text: 'a', offset: all.total });
    expect(past).toEqual({ matches: [], total: all.total, folders: [] });
    // Every folder is answered with allFolders, whatever the page.
    const every = await reader.search('m1', { text: 'a', allFolders: true });
    const page = await reader.search('m1', { text: 'a', allFolders: true, limit: 2, offset: 2 });
    expect(page.folders).toEqual(every.folders);
  });

  it('gives a relationship in the tree the classes of its ends', async () => {
    const { matches } = await reader.search('m1', { types: ['AssignmentRelationship'] });
    expect(matches.length).toBeGreaterThan(0);
    for (const match of matches) {
      const relationship = index.byId.get(match.id);
      expect(match, match.id).toMatchObject({
        sourceType: index.byId.get(str(relationship, 'source'))?.eClass,
        targetType: index.byId.get(str(relationship, 'target'))?.eClass,
      });
    }
  });
});

describe('the search criteria of Archi', () => {
  // A small model built for the criteria, including Archi's rule that the first property with a
  // chosen key decides.
  const model = createModel('Search', {
    newId: (() => {
      let next = 0;
      return () => `id-${String(++next)}`;
    })(),
  });
  const business = model.folders.find((folder) => folder.type === 'business');
  const property = (key: string, value: string) => createObject('Property', { key, value });
  const actor = createObject('BusinessActor', {
    id: 'actor',
    name: 'Insurant',
    documentation: 'Pays the premium',
    properties: [property('owner', 'Alice'), property('owner', 'Bob')],
  });
  const role = createObject('BusinessRole', {
    id: 'role',
    name: 'Customer',
    properties: [property('status', 'premium')],
  });
  const searchModel = {
    ...model,
    folders: model.folders.map((folder) =>
      folder === business ? { ...folder, elements: [actor, role] } : folder,
    ),
  } as ArchimateModel;
  const { reader } = readerOver([['s1', searchModel]]);
  const ids = async (criteria: Parameters<ModelReader['search']>[1]) =>
    (await reader.search('s1', criteria)).matches.map((match) => match.id).sort();

  it('finds the text in the name, the documentation, or property values', async () => {
    expect(await ids({ text: 'premium' })).toEqual([]);
    expect(await ids({ text: 'premium', in: ['documentation'] })).toEqual(['actor']);
    expect(await ids({ text: 'premium', in: ['properties'] })).toEqual(['role']);
    expect(await ids({ text: 'premium', in: ['documentation', 'properties'] })).toEqual([
      'actor',
      'role',
    ]);
  });

  it('finds a text in the stored name, not in the label that the tree shows for it (#307)', async () => {
    const unnamed = createObject('AssociationRelationship', {
      id: 'unnamed',
      name: '',
      source: 'actor',
      target: 'role',
    });
    const lines = createObject('BusinessRole', { id: 'lines', name: 'Claim\nhandler' });
    const named = {
      ...model,
      folders: model.folders.map((folder) =>
        folder === business
          ? { ...folder, elements: [actor, role, lines] }
          : folder.type === 'relations'
            ? { ...folder, elements: [unnamed] }
            : folder,
      ),
    } as ArchimateModel;
    const labelled = readerOver([['n1', named]]).reader;
    const types = ['BusinessRole', 'AssociationRelationship'];
    const all = (await labelled.search('n1', { types })).matches;
    expect(new Map(all.map(({ id, name, label }) => [id, { name, label }]))).toEqual(
      new Map([
        ['role', { name: 'Customer', label: 'Customer' }],
        ['lines', { name: 'Claim\nhandler', label: 'Claim handler' }],
        ['unnamed', { name: '', label: 'Association relation' }],
      ]),
    );
    const found = async (text: string) =>
      (await labelled.search('n1', { types, text })).matches.map(({ id }) => id);
    expect(await found('association')).toEqual([]);
    expect(await found('claim handler')).toEqual([]);
    expect(await found('claim')).toEqual(['lines']);
  });

  it('decides on the first property with a chosen key', async () => {
    expect(await ids({ propertyKeys: ['owner'] })).toEqual(['actor']);
    expect(await ids({ propertyKeys: ['owner'], text: 'alice', in: ['properties'] })).toEqual([
      'actor',
    ]);
    // Archi checks only the first "owner" property, whose value is Alice.
    expect(await ids({ propertyKeys: ['owner'], text: 'bob', in: ['properties'] })).toEqual([]);
  });

  it('combines a type filter with the text', async () => {
    expect(await ids({ text: 'u', types: ['BusinessRole'] })).toEqual(['role']);
    expect(await ids({ text: 'business', in: ['name'] })).toEqual(
      searchModel.folders
        .filter((folder) => folder.name.toLowerCase().includes('business'))
        .map((folder) => folder.id)
        .sort(),
    );
  });

  it('matches a regular expression anywhere in a value, ignoring case unless asked', async () => {
    expect(await ids({ text: '^ins.*nt$', regex: true })).toEqual(['actor']);
    expect(await ids({ text: 'sur', regex: true })).toEqual(['actor']);
    expect(await ids({ text: '^ins', regex: true, matchCase: true })).toEqual([]);
    expect(await ids({ text: '^Ins', regex: true, matchCase: true })).toEqual(['actor']);
    expect(await ids({ text: 'pre.ium', regex: true, in: ['documentation'] })).toEqual(['actor']);
    // Without the flag, the same text is plain text.
    expect(await ids({ text: '^ins.*nt$' })).toEqual([]);
    await expect(reader.search('s1', { text: '(unclosed', regex: true })).rejects.toMatchObject({
      code: 'InvalidSearch',
      message: 'Invalid regular expression: error parsing regexp: missing closing ): `(unclosed`',
    });
    // RE2 has no lookaround, which Java's expressions have.
    await expect(reader.search('s1', { text: '(?=a)', regex: true })).rejects.toMatchObject({
      code: 'InvalidSearch',
    });
  });

  it('refuses lookbehind, which re2js matched in quadratic time before 2.8.7', async () => {
    // GHSA-gg6h-894w-4m9c: with re2js's opt-in flag LOOKBEHINDS, a find over alternating text
    // restarted at the start of the value. The search never sets that flag and finds once per
    // value; the refusal of lookbehind is what keeps it out of the advisory's reach.
    for (const text of ['(?<=a)b', '(?<!a)b']) {
      await expect(reader.search('s1', { text, regex: true })).rejects.toMatchObject({
        code: 'InvalidSearch',
      });
    }
  });

  it('answers every folder when asked, also those without matches', async () => {
    const some = await reader.search('s1', { text: 'insurant' });
    expect(some.folders.map((folder) => folder.id)).toEqual([business?.id]);
    // A folder that matches itself is among the folders of the tree.
    const named = await reader.search('s1', { text: 'business' });
    expect(named.folders.map((folder) => folder.id)).toEqual([business?.id]);
    const all = await reader.search('s1', { text: 'insurant', allFolders: true });
    expect(all.matches.map((match) => match.id)).toEqual(['actor']);
    expect(all.folders.map((folder) => folder.id)).toEqual(
      searchModel.folders.map((folder) => folder.id),
    );
    for (const folder of all.folders) {
      expect(folder.path).toEqual([]);
    }
  });

  it('lists the property keys as Archi does: each once, not blank, ignoring case', async () => {
    const keyed = createObject('BusinessObject', {
      id: 'keyed',
      name: 'Keyed',
      properties: [
        property('beta', '1'),
        property('Alpha', '2'),
        property('  ', '3'),
        property('Gamma', '4'),
        property('delta', '5'),
        property('beta', '6'),
      ],
    });
    const keysModel = {
      ...searchModel,
      folders: searchModel.folders.map((folder) =>
        folder.id === business?.id ? { ...folder, elements: [actor, role, keyed] } : folder,
      ),
    } as ArchimateModel;
    const { reader: keys } = readerOver([['k1', keysModel]]);
    expect(await keys.propertyKeys('k1')).toEqual({
      keys: ['Alpha', 'beta', 'delta', 'Gamma', 'owner', 'status'],
    });
    await expect(keys.propertyKeys('nope')).rejects.toMatchObject({ code: 'ModelNotFound' });
  });

  it("lists the values of a key as Archi's value cell does: each once, not blank, ignoring case", async () => {
    const valued = createObject('BusinessObject', {
      id: 'valued',
      name: 'Valued',
      properties: [
        property('colour', 'red'),
        property('colour', 'Blue'),
        property('colour', '  '),
        property('Colour', 'green'),
        property('colour', 'red'),
        property('', 'keyless'),
        property('size', 'large'),
      ],
    });
    const other = createObject('BusinessObject', {
      id: 'other',
      name: 'Other',
      properties: [property('colour', 'amber')],
    });
    const valuesModel = {
      ...searchModel,
      folders: searchModel.folders.map((folder) =>
        folder.id === business?.id ? { ...folder, elements: [valued, other] } : folder,
      ),
    } as ArchimateModel;
    const { reader: values } = readerOver([['v1', valuesModel]]);
    expect(await values.propertyValues('v1', 'colour')).toEqual({
      values: ['amber', 'Blue', 'red'],
    });
    expect(await values.propertyValues('v1', 'Colour')).toEqual({ values: ['green'] });
    expect(await values.propertyValues('v1', '')).toEqual({ values: ['keyless'] });
    expect(await values.propertyValues('v1', 'weight')).toEqual({ values: [] });
    await expect(values.propertyValues('nope', 'colour')).rejects.toMatchObject({
      code: 'ModelNotFound',
    });
  });

  it('refuses a search without criteria, and an unknown concept type', async () => {
    await expect(reader.search('s1', {})).rejects.toMatchObject({ code: 'InvalidSearch' });
    await expect(reader.search('s1', { text: '' })).rejects.toMatchObject({
      code: 'InvalidSearch',
    });
    await expect(reader.search('s1', { types: ['Nobody'] })).rejects.toMatchObject({
      code: 'InvalidSearch',
    });
  });
});

describe('reads above 200 objects, which search in chunks', () => {
  // One relationship folder of 450 relationships, whose ends lie in other folders, and views of
  // 250 objects: the use in views and the ends are searched in chunks of 200 (ADR-0011).
  const large = buildLargeModel(
    { elements: 600, relationships: 450, views: 3, objectsPerView: 250, foldersPerLayer: 1 },
    7,
  );
  const { reader, triples, healthyData } = readerOver([['l1', large]], { latencyMs: 2 });
  const model = triplesToModel(triples, modelIri(BASE_IRI, 'l1')).model;
  const index = indexOf(model);
  const folders = [...index.byId.values()].filter((object) => object.eClass === 'Folder');

  it('reads every folder as the oracle, the largest one above 200 items', async () => {
    let largest = 0;
    for (const folder of folders) {
      const contents = [...list(folder, 'folders'), ...list(folder, 'elements')] as ModelObject[];
      largest = Math.max(largest, contents.length);
      const { items } = await reader.folder('l1', str(folder, 'id'));
      expect(items, str(folder, 'name')).toEqual(expectedOrder(contents, index));
    }
    expect(largest).toBeGreaterThan(200);
  });

  it('finds above 200 matches with their paths, as the oracle', async () => {
    const { matches } = await reader.search('l1', { text: 'a' });
    const expected = [...index.byId.values()].filter((object) =>
      str(object, 'name').toLowerCase().includes('a'),
    );
    expect(matches.length).toBeGreaterThan(200);
    expect(matches.map((match) => match.id).sort()).toEqual(
      expected.map((object) => str(object, 'id')).sort(),
    );
    for (const match of matches) {
      expect(match.usedInViews ?? false, match.id).toBe(
        kindOf(index.byId.get(match.id)?.eClass ?? '') === 'folder' ||
          kindOf(index.byId.get(match.id)?.eClass ?? '') === 'view'
          ? false
          : index.viewsOf.has(match.id),
      );
    }
  });

  it('runs at most 12 Trilibre calls of one read at the same time', async () => {
    const relations = folders.find(
      (folder) =>
        list(folder, 'elements').length > 200 &&
        list(folder, 'elements').every(
          (item) => kindOf((item as ModelObject).eClass) === 'relationship',
        ),
    );
    await Promise.all([
      reader.folder('l1', str(relations, 'id')),
      reader.search('l1', { text: 'a' }),
    ]);
    // Two reads at once, each within its own twelve.
    expect(healthyData.maxOpen()).toBeLessThanOrEqual(24);
    const alone = readerOver([['l1', large]], { latencyMs: 2 });
    await alone.reader.search('l1', { text: 'a' });
    expect(alone.healthyData.maxOpen()).toBeLessThanOrEqual(12);
    expect(alone.healthyData.maxOpen()).toBeGreaterThan(1);
  });
});

describe('folders with properties of their own', () => {
  // Found by the read smoke on the kitchen sink: a folder contains its own properties and
  // features too, which are no nodes of the tree and give no folder contents.
  let next = 0;
  const model = createModel('Folders', { newId: () => `id-${String(++next)}` });
  const property = createObject('Property', { key: 'k', value: 'v' });
  const onlyProperties = createObject('Folder', {
    id: 'only-properties',
    name: 'Only properties',
    type: 'user',
    properties: [property],
  });
  const actor = createObject('BusinessActor', { id: 'actor', name: 'Actor' });
  const business = model.folders.find((folder) => folder.type === 'business');
  const folderModel = {
    ...model,
    folders: model.folders.map((folder) =>
      folder === business
        ? { ...folder, properties: [property], folders: [onlyProperties], elements: [actor] }
        : folder,
    ),
  } as ArchimateModel;
  const { reader } = readerOver([['f1', folderModel]]);

  it('shows the contents of a folder, not its properties', async () => {
    const { items } = await reader.folder('f1', business?.id ?? '');
    expect(items.map((item) => [item.id, item.kind])).toEqual([
      ['only-properties', 'folder'],
      ['actor', 'element'],
    ]);
  });

  it("gives a folder's own properties apart from its contents", async () => {
    const result = await reader.folder('f1', business?.id ?? '');
    expect(result.properties).toEqual([{ key: 'k', value: 'v' }]);
    expect(result.documentation).toBe('');
    expect((await reader.folder('f1', 'only-properties')).properties).toEqual([
      { key: 'k', value: 'v' },
    ]);
  });

  it('finds no contents in a folder with only properties', async () => {
    const { items } = await reader.folder('f1', business?.id ?? '');
    expect(items[0]).toMatchObject({ id: 'only-properties', hasChildren: false });
    expect((await reader.folder('f1', 'only-properties')).items).toEqual([]);
    const tree = await reader.tree('f1');
    expect(tree.items.find((item) => item.id === business?.id)).toMatchObject({
      hasChildren: true,
    });
  });
});

describe('the concepts of a view, with what their figures depend on', () => {
  const file = loadArchimateFile(new Uint8Array(readFileSync(KITCHEN_SINK)));
  const kitchenSink = file.model;
  const { reader, triples } = readerOver([['k1', kitchenSink, file.images]]);
  const index = indexOf(triplesToModel(triples, modelIri(BASE_IRI, 'k1')).model);
  const views = [...index.byId.values()].filter((object) => kindOf(object.eClass) === 'view');

  it('gives junction types, access types, strengths, and directions as the concept details do', async () => {
    const seen = new Set<string>();
    for (const view of views) {
      const { concepts } = await reader.view('k1', str(view, 'id'));
      for (const concept of concepts) {
        const details = await reader.concept('k1', concept.id);
        expect(concept, concept.id).toEqual({
          id: details.id,
          kind: details.kind,
          type: details.type,
          name: details.name,
          label: details.label,
          ...(concept.specialization === undefined
            ? {}
            : { specialization: concept.specialization }),
          ...(concept.specializationImage === undefined
            ? {}
            : { specializationImage: concept.specializationImage }),
          ...(details.accessType === undefined ? {} : { accessType: details.accessType }),
          ...(details.strength === undefined ? {} : { strength: details.strength }),
          ...(details.directed === undefined ? {} : { directed: details.directed }),
          ...(details.junctionType === undefined ? {} : { junctionType: details.junctionType }),
        });
        for (const field of ['accessType', 'strength', 'directed', 'junctionType'] as const) {
          if (concept[field] !== undefined) {
            seen.add(`${field}=${String(concept[field])}`);
          }
        }
      }
    }
    // The kitchen sink shows every variant in its views.
    expect([...seen].sort()).toEqual(
      expect.arrayContaining([
        'accessType=access',
        'accessType=read',
        'accessType=readWrite',
        'accessType=write',
        'directed=false',
        'directed=true',
        'junctionType=and',
        'junctionType=or',
        'strength=',
        'strength=++',
      ]),
    );
  });

  it('gives the image of the primary specialization, when it has one', async () => {
    const images = new Map(
      list(kitchenSink, 'profiles').map((profile) => [
        str(profile, 'id'),
        str(profile, 'imagePath'),
      ]),
    );
    const seen = new Set<string>();
    for (const view of views) {
      const { concepts } = await reader.view('k1', str(view, 'id'));
      for (const concept of concepts) {
        const [primary] = list(index.byId.get(concept.id), 'profiles');
        const image = typeof primary === 'string' ? images.get(primary) : undefined;
        expect(concept.specializationImage, concept.id).toBe(image === '' ? undefined : image);
        if (concept.specializationImage !== undefined) {
          seen.add(concept.specializationImage);
        }
      }
    }
    // The Customer and Microservice specializations have images; Server has none.
    expect([...seen].sort()).toEqual([
      'images/_Y3Z1d3Nya3lrfn1_e3pzgQ.png',
      'images/_bWpldXN4a3l-cm1weXZxgQ.png',
    ]);
  });

  it('reads every image of the model, byte for byte as the file holds it', async () => {
    expect(file.images.size).toBe(4);
    for (const [path, bytes] of file.images) {
      const image = await reader.image('k1', path);
      expect(image.path).toBe(path);
      expect(Buffer.from(image.bytes).equals(Buffer.from(bytes)), path).toBe(true);
    }
  });
});

describe('the images of a model', () => {
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2]);
  const { reader } = readerOver([
    [
      'm1',
      archisurance(),
      new Map([
        ['images/a.svg', svg],
        ['images/b.png', png],
      ]),
    ],
    ['m2', archisurance()],
  ]);

  it('reads an image stored as SVG source and one stored as bytes', async () => {
    expect((await reader.image('m1', 'images/a.svg')).bytes).toEqual(svg);
    expect((await reader.image('m1', 'images/b.png')).bytes).toEqual(png);
  });

  it('keeps each image to its own model', async () => {
    await expect(reader.image('m2', 'images/b.png')).rejects.toMatchObject({
      code: 'ImageNotFound',
    });
  });

  it('answers ImageNotFound for an unknown path, and ModelNotFound for an unknown model', async () => {
    await expect(reader.image('m1', 'images/none.png')).rejects.toMatchObject({
      code: 'ImageNotFound',
    });
    await expect(reader.image('nope', 'images/b.png')).rejects.toMatchObject({
      code: 'ModelNotFound',
    });
  });
});

/**
 * The labels of the components of every view of a model as the oracle renders them: with the
 * renderers of core on the whole model in memory.
 */
function expectedLabels(model: ArchimateModel): Map<string, Record<string, string>> {
  const index = indexModel(model);
  const context = labelContext(index);
  const byView = new Map<string, Record<string, string>>();
  for (const object of index.byId.values()) {
    const expression = labelExpressionOf(object);
    if (
      expression === undefined ||
      expression === '' ||
      !supportsLabelExpression(object, context)
    ) {
      continue;
    }
    // The view that holds the component.
    let view: string | undefined = index.parentId.get(str(object, 'id'));
    while (view !== undefined && kindOf(index.byId.get(view)?.eClass ?? '') !== 'view') {
      view = index.parentId.get(view);
    }
    if (view === undefined) {
      continue;
    }
    const labels = byView.get(view) ?? {};
    labels[str(object, 'id')] = renderLabel(object, context, '', {
      documentationText: markdownText,
    });
    byView.set(view, labels);
  }
  return byView;
}

describe('the labels of components with a label expression', () => {
  it('renders those of the kitchen sink as the oracle does', async () => {
    const file = loadArchimateFile(new Uint8Array(readFileSync(KITCHEN_SINK)));
    const { reader } = readerOver([['k1', file.model]]);
    const expected = expectedLabels(file.model);
    const views = [...indexModel(file.model).byId.values()].filter(
      (object) => kindOf(object.eClass) === 'view',
    );
    for (const view of views) {
      const { labels } = await reader.view('k1', str(view, 'id'));
      expect(labels, str(view, 'name')).toEqual(expected.get(str(view, 'id')) ?? {});
    }
    // The label expressions of the Appearance view, as Archi's image shows them.
    const { labels } = await reader.view('k1', 'id-view-appearance');
    expect(labels['id-av-specialization']).toBe('Customer: Customer');
    expect(labels['id-av-label']?.split('\n')[1]).toBe('(Business Object)');
  });

  it('reaches the model, folders, parents, connections, and relationships as the oracle does', async () => {
    let next = 0;
    const base = createModel('Labels', { newId: () => `id-${String(++next)}` });
    const feature = (value: string) => [
      createObject('Feature', { name: 'labelExpression', value }),
    ];
    const property = (key: string, value: string) => createObject('Property', { key, value });
    const actor = createObject('BusinessActor', {
      id: 'a-actor',
      name: 'Actor',
      documentation: '1. one\n1. two\n\n**bold**',
      properties: [property('en', 'English'), property('p', '$model{name}')],
      profiles: ['profile'],
    });
    const role = createObject('BusinessRole', { id: 'b-role', name: 'Role' });
    const service = createObject('BusinessService', { id: 'c-service', name: 'Service' });
    const assignment = createObject('AssignmentRelationship', {
      id: 'r1-assignment',
      source: 'a-actor',
      target: 'b-role',
    });
    const serving = createObject('ServingRelationship', {
      id: 'r2-serving',
      source: 'c-service',
      target: 'a-actor',
    });
    const connection = createObject('DiagramModelConnection', {
      id: 'v-connection',
      source: 'v-note',
      target: 'v-role',
      features: feature('$source{content}|$target{name}|${type}'),
    });
    const note = createObject('DiagramModelNote', {
      id: 'v-note',
      content: 'Note text',
      sourceConnections: [connection],
      features: feature('${content}!'),
    });
    const roleObject = createObject('DiagramModelArchimateObject', {
      id: 'v-role',
      archimateElement: 'b-role',
      targetConnections: ['v-connection'],
      features: feature('$parent{name}|$connection:source{content}|${propertiesvalues}'),
    });
    const group = createObject('DiagramModelGroup', {
      id: 'v-group',
      name: 'Group',
      children: [roleObject],
      features: feature(''),
    });
    const actorObject = createObject('DiagramModelArchimateObject', {
      id: 'v-actor',
      archimateElement: 'a-actor',
      features: feature(
        [
          '${name}',
          '$model{name}',
          '$model{documentation}',
          '${property:$model{property:lang}}',
          '${property:p}',
          '$mfolder{name}',
          '$mfolder{property:fk}',
          '$vfolder{property:vk}',
          '${doc}',
          '$assignment:target{name}',
          '$serving:source{type}',
          '${specialization}',
          '${viewpoint}',
          '$view{name}',
          '${if:${property:none}:yes:no}',
        ].join('|'),
      ),
    });
    const view = createObject('ArchimateDiagramModel', {
      id: 'view',
      name: 'Labelled view',
      viewpoint: 'organization',
      children: [actorObject, group, note],
    });
    const model: ArchimateModel = {
      ...base,
      purpose: '**Purpose**',
      properties: [property('lang', 'en')],
      profiles: [createObject('Profile', { id: 'profile', name: 'Special' })],
      folders: base.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, properties: [property('fk', 'folder')], elements: [actor, role, service] }
          : folder.type === 'relations'
            ? { ...folder, elements: [assignment, serving] }
            : folder.type === 'diagrams'
              ? { ...folder, properties: [property('vk', 'views')], elements: [view] }
              : folder,
      ),
    };
    const { reader } = readerOver([['m1', model]]);
    const { labels } = await reader.view('m1', 'view');
    expect(labels).toEqual(expectedLabels(model).get('view'));
    expect(labels['v-actor']?.split('|')).toEqual([
      'Actor',
      'Labels',
      'Purpose',
      'English',
      'Labels',
      'Business',
      'folder',
      'views',
      '1. one\n2. two\n\nbold',
      'Role',
      'Business Service',
      'Special',
      'Organization',
      'Labelled view',
      'no',
    ]);
    expect(labels['v-role']).toBe('Group|Note text|');
    expect(labels['v-note']).toBe('Note text!');
    // Archi knows $connection:source{content}, not $source{content}, which stays as it is.
    expect(labels['v-connection']).toBe('$source{content}|Role|Connection');
    // An empty expression renders nothing of its own.
    expect(labels).not.toHaveProperty('v-group');
  });

  it('reads a view whose label shows 100 kB of Markdown tables as one with a short text (#475)', async () => {
    // markdown-it fills each short row of a table up to the columns of its head: rendering this
    // documentation took 9.7 s before the bound on the empty cells at the ends of rows.
    const table = `|${'x|'.repeat(256)}\n|${'-|'.repeat(256)}\n${'|x\n'.repeat(260)}\n`;
    const documentation = table.repeat(Math.ceil(100_000 / table.length));
    const modelWith = (text: string): ArchimateModel => {
      let next = 0;
      const base = createModel('Tables', { newId: () => `id-${String(++next)}` });
      const actor = createObject('BusinessActor', { id: 'a', name: 'A', documentation: text });
      const view = createObject('ArchimateDiagramModel', {
        id: 'view',
        name: 'View',
        children: [
          createObject('DiagramModelArchimateObject', {
            id: 'v-a',
            archimateElement: 'a',
            features: [
              createObject('Feature', { name: 'labelExpression', value: '${documentation}' }),
            ],
          }),
        ],
      });
      return {
        ...base,
        folders: base.folders.map((folder) =>
          folder.type === 'business'
            ? { ...folder, elements: [actor] }
            : folder.type === 'diagrams'
              ? { ...folder, elements: [view] }
              : folder,
        ),
      };
    };
    const { reader } = readerOver([
      ['long', modelWith(documentation)],
      ['short', modelWith('|a|b|\n|-|-|\n|x\n')],
    ]);
    const short = await counted(() => reader.view('short', 'view'));
    expect(short.result.labels['v-a']).toBe('a| b\nx| ');
    const long = await counted(() => reader.view('long', 'view'));
    expect(long.calls).toBe(short.calls);
    // The label shows the start of the text, within the bound of a label (#484).
    expect(long.result.labels['v-a']).toBe(
      markdownText(documentation).slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT,
    );
  });

  it('converts each documentation once per read, and bounds every label of it (#484)', async () => {
    // 108 kB of paragraphs: a view whose labels show it 100 times each made 200 conversions of it
    // and labels of 10.8 MB.
    const documentation = 'A paragraph of documentation.\n\n'.repeat(3_500);
    let next = 0;
    const base = createModel('Repeats', { newId: () => `id-${String(++next)}` });
    const actor = createObject('BusinessActor', { id: 'a', name: 'A', documentation });
    const component = (id: string, expression: string) =>
      createObject('DiagramModelArchimateObject', {
        id,
        archimateElement: 'a',
        features: [createObject('Feature', { name: 'labelExpression', value: expression })],
      });
    const view = createObject('ArchimateDiagramModel', {
      id: 'view',
      name: 'View',
      children: [
        component('v-1', '${documentation}'.repeat(100)),
        component('v-2', '${doc}|$model{documentation}'.repeat(100)),
      ],
    });
    const model: ArchimateModel = {
      ...base,
      purpose: '**Purpose**',
      folders: base.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, elements: [actor] }
          : folder.type === 'diagrams'
            ? { ...folder, elements: [view] }
            : folder,
      ),
    };
    const { reader } = readerOver([['m1', model]]);
    // Counted, not spied on: a spy would keep the arguments of every call.
    const prototype = MarkdownIt.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own instance below
    const parse = prototype.parse;
    const parsed: number[] = [];
    prototype.parse = function (...args) {
      parsed.push(args[0].length);
      return parse.apply(this, args);
    };
    try {
      const { labels } = await reader.view('m1', 'view');
      // The concept's documentation and the model's purpose, once each for the whole read.
      expect(parsed.toSorted((a, b) => a - b)).toEqual([
        '**Purpose**'.length,
        documentation.length,
      ]);
      const text = markdownText(documentation);
      expect(labels['v-1']).toBe(text.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT);
      // The text of the documentation alone is longer than the bound.
      expect(labels['v-2']).toBe(labels['v-1']);
    } finally {
      prototype.parse = parse;
    }
  });

  it('shares one bound of work among the labels of a read, and renders the tree short (#484)', async () => {
    // Each label of 108 kB of documentation stays within its own bound; a view or a folder of
    // many of them took that work once per label, on the thread that answers every request.
    const documentation = 'A paragraph of documentation.\n\n'.repeat(3_500);
    const text = markdownText(documentation);
    const cut = text.slice(0, LABEL_LENGTH - LABEL_CUT.length) + LABEL_CUT;
    // 800 labels of it take more than the work of one read, as each renders 100,000 characters:
    // some 710 of them render within the budget of 1.5 billion (issue #501's second review).
    const count = 800;
    let next = 0;
    const base = createModel('Many', { newId: () => `id-${String(++next)}` });
    const actors = Array.from({ length: count }, (_, at) =>
      createObject('BusinessActor', { id: `a${at}`, name: `A${at}`, documentation }),
    );
    const view = createObject('ArchimateDiagramModel', {
      id: 'view',
      name: 'View',
      children: actors.map((_, at) =>
        createObject('DiagramModelArchimateObject', {
          id: `v-${at}`,
          archimateElement: `a${at}`,
          features: [
            createObject('Feature', { name: 'labelExpression', value: '${documentation}' }),
          ],
        }),
      ),
    });
    const shown = createObject('Folder', {
      id: 'shown',
      name: 'Shown',
      features: [createObject('Feature', { name: 'labelExpression', value: '${documentation}' })],
      elements: actors,
    });
    const model: ArchimateModel = {
      ...base,
      folders: base.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, folders: [shown] }
          : folder.type === 'diagrams'
            ? { ...folder, elements: [view] }
            : folder,
      ),
    };
    const { reader } = readerOver([['m1', model]]);
    const { labels } = await reader.view('m1', 'view');
    const texts = Object.values(labels);
    expect(texts).toHaveLength(count);
    const rendered = texts.filter((label) => label === cut).length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered + texts.filter((label) => label === LABEL_ERROR).length).toBe(count);
    expect(rendered).toBeLessThan(count);
    // The model tree shows 256 characters of each text and renders 4,096 of them, so the labels
    // of a folder, and of a search over the model, stay well within the work of one read.
    const start = normaliseLineBreaks(text).slice(0, 256);
    const { items } = await reader.folder('m1', 'shown');
    const tree = items.map((item) => item.text);
    expect(tree).toHaveLength(count);
    expect(tree).toEqual(Array<string>(count).fill(start));
    const { matches } = await reader.search('m1', { text: 'A' });
    const found = matches.filter((match) => match.kind !== 'folder').map((match) => match.text);
    expect(found).toEqual(Array<string>(count).fill(start));
    // The view spends the read's budget, some 2 s, and the tree and the search convert each
    // documentation again: about 30 s on a machine under a load of 70, so this test has twice that.
  }, 60_000);
});

describe('the label expressions of folders in the model tree', () => {
  let next = 0;
  const base = createModel('Tree labels', { newId: () => `id-${String(++next)}` });
  const feature = (value: string) => [createObject('Feature', { name: 'labelExpression', value })];
  const property = (key: string, value: string) => createObject('Property', { key, value });
  const alpha = createObject('BusinessActor', {
    id: 'alpha',
    name: 'Alpha',
    properties: [property('rank', '2')],
    profiles: ['special'],
  });
  const beta = createObject('BusinessRole', {
    id: 'beta',
    name: 'Beta',
    properties: [property('rank', '1')],
  });
  const unranked = createObject('BusinessEvent', { id: 'gamma', name: 'Gamma' });
  const long = createObject('BusinessObject', {
    id: 'long',
    name: 'Long',
    documentation: `first line\nsecond line ${'x'.repeat(300)}`,
  });
  const assignment = createObject('AssignmentRelationship', {
    id: 'assigned',
    name: 'assigns',
    source: 'alpha',
    target: 'beta',
  });
  const dmo = createObject('DiagramModelArchimateObject', { id: 'dmo', archimateElement: 'alpha' });
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'Org view',
    viewpoint: 'organization',
    children: [dmo],
  });
  const inner = createObject('Folder', {
    id: 'inner',
    name: 'Inner',
    properties: [property('k', 'inner value')],
    elements: [alpha, beta, unranked],
  });
  const documents = createObject('Folder', {
    id: 'documents',
    name: 'Documents',
    features: feature('${doc}'),
    elements: [long],
  });
  const model: ArchimateModel = {
    ...base,
    profiles: [createObject('Profile', { id: 'special', name: 'Special' })],
    folders: base.folders.map((folder) =>
      folder.type === 'business'
        ? {
            ...folder,
            features: feature(
              '${if:${property:rank}:${property:rank}. ${name} ${specialization} in $mfolder{name} ($parent{property:k}) of $model{name}}',
            ),
            folders: [inner, documents],
          }
        : folder.type === 'relations'
          ? { ...folder, features: feature('${name} [${type}]'), elements: [assignment] }
          : folder.type === 'diagrams'
            ? {
                ...folder,
                features: feature('${viewpoint}: ${name} in $vfolder{name}'),
                elements: [view],
              }
            : folder,
    ),
  };
  const { reader } = readerOver([['m1', model]]);
  const index = indexModel(model);
  const context = labelContext(index);
  /** The oracle: the text that Archi's tree shows for an object. */
  const rendered = (id: string): string | undefined => {
    const object = index.byId.get(id);
    const expression = object === undefined ? undefined : ancestorFolderExpression(object, context);
    if (object === undefined || expression === undefined) {
      return undefined;
    }
    const text = normaliseLineBreaks(
      renderLabelExpression(object, expression, context, '', { documentationText: markdownText }),
    );
    return text === '' ? undefined : text.slice(0, 256);
  };

  it('shows the rendered text of what lies below, and orders it by that text', async () => {
    const { items } = await reader.folder('m1', 'inner');
    expect(items.map((item) => [item.id, item.text])).toEqual([
      ['beta', rendered('beta')],
      ['alpha', rendered('alpha')],
      // An empty rendered text leaves the label.
      ['gamma', 'Gamma'],
    ]);
    expect(rendered('alpha')).toBe('2. Alpha Special in Inner (inner value) of Tree labels');
    expect(rendered('beta')).toBe('1. Beta  in Inner (inner value) of Tree labels');
    expect(items.find((item) => item.id === 'alpha')?.label).toBe('Alpha');
  });

  it('shows at most 256 characters, with line breaks as spaces', async () => {
    const { items } = await reader.folder('m1', 'documents');
    const text = items[0]?.text ?? '';
    expect(text).toHaveLength(256);
    expect(text.startsWith('first line second line xxx')).toBe(true);
    expect(text).toBe(rendered('long'));
  });

  it('renders relationships and views with the expressions of their folders', async () => {
    const relations = await reader.folder(
      'm1',
      str(
        model.folders.find((f) => f.type === 'relations'),
        'id',
      ),
    );
    expect(relations.items.map((item) => item.text)).toEqual(['assigns [Assignment relation]']);
    const views = await reader.folder(
      'm1',
      str(
        model.folders.find((f) => f.type === 'diagrams'),
        'id',
      ),
    );
    expect(views.items.map((item) => item.text)).toEqual(['Organization: Org view in Views']);
  });

  it('shows the rendered text in the search, and in the views that use a concept', async () => {
    const { matches } = await reader.search('m1', { text: 'a' });
    for (const match of matches) {
      expect(match.text, match.id).toBe(rendered(match.id) ?? match.text);
    }
    expect(matches.find((match) => match.id === 'alpha')?.text).toBe(rendered('alpha'));
    // With a property criterion, the properties that the search read serve the expressions too.
    const byProperty = await reader.search('m1', { propertyKeys: ['rank'] });
    expect(byProperty.matches.map((match) => [match.id, match.text])).toEqual([
      ['beta', rendered('beta')],
      ['alpha', rendered('alpha')],
    ]);
    const { items } = await reader.conceptViews('m1', 'alpha');
    expect(items.map((item) => item.label)).toEqual(['Organization: Org view in Views']);
  });
});

describe('the reasons why a read fails', () => {
  const { reader } = readerOver([['m1', archisurance()]]);

  it('answers ModelNotFound for a missing or invalid model, on every read', async () => {
    for (const read of [
      () => reader.model('nope'),
      () => reader.tree('nope'),
      () => reader.folder('nope', 'x'),
      () => reader.concept('nope', 'x'),
      () => reader.relations('nope', 'x'),
      () => reader.conceptViews('nope', 'x'),
      () => reader.view('nope', 'x'),
      () => reader.image('nope', 'images/x.png'),
      () => reader.search('nope', { text: 'x' }),
      () => reader.tree('not a model id'),
    ]) {
      await expect(read()).rejects.toMatchObject({ name: 'ModelReadError', code: 'ModelNotFound' });
    }
  });

  it('answers the missing folder, concept, or view', async () => {
    await expect(reader.folder('m1', 'x')).rejects.toMatchObject({ code: 'FolderNotFound' });
    await expect(reader.concept('m1', 'x')).rejects.toMatchObject({ code: 'ConceptNotFound' });
    await expect(reader.relations('m1', 'x')).rejects.toMatchObject({ code: 'ConceptNotFound' });
    await expect(reader.conceptViews('m1', 'x')).rejects.toMatchObject({
      code: 'ConceptNotFound',
    });
    await expect(reader.view('m1', 'x')).rejects.toMatchObject({ code: 'ViewNotFound' });
  });

  it('answers StoredModelInvalid for a relationship whose end the store lacks', async () => {
    let next = 0;
    const base = createModel('Broken', { newId: () => `id-${String(++next)}` });
    const actor = createObject('BusinessActor', { id: 'actor', name: 'Actor' });
    const role = createObject('BusinessRole', { id: 'role', name: 'Role' });
    const assignment = createObject('AssignmentRelationship', {
      id: 'assignment',
      name: 'Assigns',
      source: 'actor',
      target: 'role',
    });
    const brokenModel = {
      ...base,
      folders: base.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, elements: [actor, role] }
          : folder.type === 'relations'
            ? { ...folder, elements: [assignment] }
            : folder,
      ),
    } as ArchimateModel;
    const roleIri = resourceIri(modelIri(BASE_IRI, 'b1'), 'concept', 'role');
    const broken = readerOver([['b1', brokenModel]], {
      keep: (triple) => triple.subject !== roleIri,
    });
    const relations = brokenModel.folders.find((folder) => folder.type === 'relations');
    for (const read of [
      () => broken.reader.relations('b1', 'actor'),
      () => broken.reader.concept('b1', 'assignment'),
      () => broken.reader.folder('b1', relations?.id ?? ''),
      () => broken.reader.search('b1', { text: 'assigns' }),
    ]) {
      await expect(read()).rejects.toMatchObject({ code: 'StoredModelInvalid' });
    }
  });

  it('answers StorageUnavailable when Trilibre cannot be reached', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    const unreachable = createModelReader({ client, baseIri: BASE_IRI });
    await expect(unreachable.tree('m1')).rejects.toBeInstanceOf(ModelReadError);
    await expect(unreachable.tree('m1')).rejects.toMatchObject({ code: 'StorageUnavailable' });
  });
});
