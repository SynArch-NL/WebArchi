// The depth at which the objects of a model lie in its file (issue #360): every object that a
// model contains is an element a level below its container, so that the object with an ID that
// lies deepest is told from the model alone, as deep as its file nests it.

import { createObject } from '@webarchi/core';
import { nestedFoldersModel } from '@webarchi/core/testing';
import { SaxesParser } from 'saxes';
import { describe, expect, it } from 'vitest';

import {
  MAX_OBJECT_DEPTH,
  MAX_XML_DEPTH,
  deepestObject,
  objectNestingProblem,
  parseArchimateXml,
  serializeArchimateXml,
} from '../src/index.ts';
import { readArchiTestModel, type ArchiTestModel } from './archi-test-models.ts';
import { buildKitchenSink } from './fixtures/kitchen-sink/kitchen-sink.ts';

/** The deepest element with an `id` in a file, below its root, and its depth. */
function deepestInFile(xml: string): { id: string; depth: number } | undefined {
  const parser = new SaxesParser();
  let depth = 0;
  let deepest: { id: string; depth: number } | undefined;
  parser.on('opentag', (tag) => {
    depth += 1;
    const id = tag.attributes.id;
    if (depth > 1 && typeof id === 'string' && depth > (deepest?.depth ?? 0)) {
      deepest = { id, depth };
    }
  });
  parser.on('closetag', () => {
    depth -= 1;
  });
  parser.write(xml).close();
  return deepest;
}

describe('the depth of the objects of a model in its file (#360)', () => {
  it('is that of their elements in the file that the model writes', () => {
    const names: readonly ArchiTestModel[] = [
      'archisurance',
      'copySnapshot',
      'deleteHandler',
      'findReplace',
      'testModel1',
      'importer',
    ];
    const models = [
      ...names.map((name) => parseArchimateXml(readArchiTestModel(name)).model),
      buildKitchenSink().model,
      nestedFoldersModel(40),
    ];
    for (const model of models) {
      expect(deepestObject(model)?.depth).toBe(deepestInFile(serializeArchimateXml(model))?.depth);
    }
  });

  it('counts the connections from a connection in the connection they come from', () => {
    const c2 = createObject('DiagramModelConnection', { id: 'c2', source: 'c1', target: 'g' });
    const c1 = createObject('DiagramModelConnection', {
      id: 'c1',
      source: 'g',
      target: 'g',
      sourceConnections: [c2],
    });
    const view = createObject('ArchimateDiagramModel', {
      id: 'v',
      children: [createObject('DiagramModelGroup', { id: 'g', sourceConnections: [c1] })],
    });
    const plain = nestedFoldersModel(1);
    const model = {
      ...plain,
      folders: plain.folders.map((folder) =>
        folder.type === 'diagrams' ? { ...folder, elements: [view] } : folder,
      ),
    };
    // The model, Views, the view, the group, and the two connections.
    expect(deepestObject(model)).toEqual({ id: 'c2', depth: 6 });
  });

  it('tells a model whose objects lie deeper than an edit may leave them', () => {
    // The innermost folder lies two levels below its count: below the model and Other.
    expect(deepestObject(nestedFoldersModel(MAX_OBJECT_DEPTH - 2))).toEqual({
      id: `nested-${String(MAX_OBJECT_DEPTH - 2)}`,
      depth: MAX_OBJECT_DEPTH,
    });
    expect(objectNestingProblem(nestedFoldersModel(MAX_OBJECT_DEPTH - 2))).toBeUndefined();
    expect(objectNestingProblem(nestedFoldersModel(MAX_XML_DEPTH - 2))).toBe(
      'Object nested-254 lies 256 levels deep in a model file, deeper than the 255 at which an ' +
        'object still holds its parts within the 256 levels that a model file may nest.',
    );
    // A walk without recursion: a model nested far deeper than a file may.
    expect(deepestObject(nestedFoldersModel(100_000))?.depth).toBe(100_002);
  });
});
