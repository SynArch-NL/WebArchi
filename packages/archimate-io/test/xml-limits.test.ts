// The depth at which the objects of a model lie in its file (issue #360): every object that a
// model contains is an element a level below its container, so that the object with an ID that
// lies deepest is told from the model alone, as deep as its file nests it.

import { createObject, type ArchimateModel } from '@webarchi/core';
import { nestedFoldersModel } from '@webarchi/core/testing';
import { SaxesParser } from 'saxes';
import { describe, expect, it } from 'vitest';

import {
  MAX_OBJECT_DEPTH,
  deepestObject,
  objectMadeTooDeep,
  objectNestingProblem,
  serializeArchimateXml,
} from '../src/index.ts';
import { parseArchimateXml } from '../src/parse.ts';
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
    expect(objectNestingProblem(nestedFoldersModel(MAX_OBJECT_DEPTH - 1))).toBe(
      'Object nested-251 lies 253 levels deep in a model file, deeper than the 252 at which an ' +
        'object and its parts still fit within the 256 levels that a model file or an Open ' +
        'Exchange file may nest.',
    );
    // A long ID from a file is shown shortened, as in the other sentences about such an ID.
    const longId = nestedFoldersModel(MAX_OBJECT_DEPTH - 1);
    innermostOf(longId).id = `id-${'x'.repeat(150)}`;
    expect(objectNestingProblem(longId)).toMatch(new RegExp(`^Object id-${'x'.repeat(57)}… lies `));
    // A walk without recursion: a model nested far deeper than a file may.
    expect(deepestObject(nestedFoldersModel(100_000))?.depth).toBe(100_002);
  });

  it('tells what the next content of a model makes too deep, not what lay so deep before', () => {
    const current = nestedFoldersModel(MAX_OBJECT_DEPTH);
    // Unchanged, or with a folder added higher up, nothing lies deeper than it did.
    expect(objectMadeTooDeep(current, current)).toBeUndefined();
    const added = nestedFoldersModel(MAX_OBJECT_DEPTH);
    const other = added.folders.find((folder) => folder.type === 'other');
    (other as unknown as { folders: unknown[] }).folders.push(
      createObject('Folder', { id: 'beside', name: 'Beside' }),
    );
    expect(objectMadeTooDeep(added, current)).toBeUndefined();
    // A folder added below the innermost one is new there.
    const below = nestedFoldersModel(MAX_OBJECT_DEPTH);
    (innermostOf(below) as unknown as { folders: unknown[] }).folders.push(
      createObject('Folder', { id: 'below', name: 'Below' }),
    );
    expect(objectMadeTooDeep(below, current)).toEqual({
      id: 'below',
      depth: MAX_OBJECT_DEPTH + 3,
    });
    // The same folders a level deeper lie deeper than they did: the deepest is named.
    expect(objectMadeTooDeep(nestedFoldersModel(MAX_OBJECT_DEPTH + 1), current)).toEqual({
      id: `nested-${String(MAX_OBJECT_DEPTH + 1)}`,
      depth: MAX_OBJECT_DEPTH + 3,
    });
    // Without a current content, as for a new model, it is the deepest object too deep.
    expect(objectMadeTooDeep(current, nestedFoldersModel(1))).toEqual({
      id: `nested-${String(MAX_OBJECT_DEPTH)}`,
      depth: MAX_OBJECT_DEPTH + 2,
    });
  });
});

/** The innermost folder of a model of `nestedFoldersModel`. */
function innermostOf(model: ArchimateModel): { id: string } {
  let innermost = model.folders.find((folder) => folder.type === 'other')?.folders[0];
  while (innermost?.folders[0] !== undefined) {
    innermost = innermost.folders[0];
  }
  if (innermost === undefined) {
    throw new Error('The model holds no nested folders');
  }
  return innermost;
}
