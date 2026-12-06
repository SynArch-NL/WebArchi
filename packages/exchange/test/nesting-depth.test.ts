// The exports of a model whose objects keep to `MAX_OBJECT_DEPTH` open again in the Open Exchange
// format too (issue #360): the limit is derived from the levels that this writer adds, which the
// test holds it to, at the deepest place of a folder and of a view.

import {
  EXCHANGE_NODE_PARTS,
  EXCHANGE_VIEW_DEPTH,
  LEAST_VIEW_DEPTH,
  MAX_OBJECT_DEPTH,
  MAX_XML_DEPTH,
  deepestObject,
} from '@webarchi/archimate-io';
import {
  createObject,
  topFolder,
  type ArchimateModel,
  type DiagramModelGroup,
  type ModelObject,
} from '@webarchi/core';
import { nestedFoldersModel } from '@webarchi/core/testing';
import { describe, expect, it } from 'vitest';

import {
  nestsTooDeep,
  parseExchangeXml,
  validateExchangeXml,
  writeExchangeXml,
} from '../src/index.ts';

/** The depth of the deepest element of an XML text that the writer made, the root being 1. */
function depthOf(xml: string): number {
  let depth = 0;
  let deepest = 0;
  for (const [tag] of xml.matchAll(/<[^>]*>/g)) {
    if (tag.startsWith('<?') || tag.startsWith('<!')) {
      continue;
    }
    if (tag.startsWith('</')) {
      depth -= 1;
    } else {
      depth += 1;
      deepest = Math.max(deepest, depth);
      if (tag.endsWith('/>')) {
        depth -= 1;
      }
    }
  }
  return deepest;
}

/**
 * A model whose folders lie inside one another down to `deepest`, the innermost with its
 * documentation, and whose view in the folder Views holds groups inside one another down to
 * `deepest` too, with an element.
 */
function deepModel(deepest: number): ArchimateModel {
  const model = nestedFoldersModel(deepest - 2);
  let innermost = topFolder(model, 'other')?.folders[0];
  while (innermost?.folders[0] !== undefined) {
    innermost = innermost.folders[0];
  }
  (innermost as { documentation: string }).documentation = 'At the deepest place';
  let group: DiagramModelGroup | undefined;
  for (let level = deepest - LEAST_VIEW_DEPTH; level >= 1; level -= 1) {
    group = createObject('DiagramModelGroup', {
      id: `g-${String(level)}`,
      name: `Group ${String(level)}`,
      bounds: createObject('Bounds', { x: 10, y: 10, width: 120, height: 55 }),
      children: group === undefined ? [] : [group],
    });
  }
  const view = createObject('ArchimateDiagramModel', {
    id: 'v',
    name: 'Deep',
    children: group === undefined ? [] : [group],
  });
  (topFolder(model, 'diagrams') as unknown as { elements: ModelObject[] }).elements.push(view);
  // An exchange file holds an element at least.
  (topFolder(model, 'business') as unknown as { elements: ModelObject[] }).elements.push(
    createObject('BusinessActor', { id: 'a', name: 'Actor' }),
  );
  return model;
}

describe('the depth of an exported model (#360)', () => {
  it('derives the deepest place of an object from the levels that the writer adds', () => {
    expect(MAX_OBJECT_DEPTH).toBe(
      MAX_XML_DEPTH - EXCHANGE_NODE_PARTS - (EXCHANGE_VIEW_DEPTH - LEAST_VIEW_DEPTH),
    );
  });

  it('writes a model at the deepest place to a file that opens again', () => {
    const model = deepModel(MAX_OBJECT_DEPTH);
    expect(deepestObject(model)?.depth).toBe(MAX_OBJECT_DEPTH);
    const xml = writeExchangeXml(model, { organizations: true });
    // The style of the innermost group lies as deep as a file may nest.
    expect(depthOf(xml)).toBe(MAX_XML_DEPTH);
    expect(nestsTooDeep(xml)).toBe(false);
    expect(validateExchangeXml(xml).valid).toBe(true);
    expect(deepestObject(parseExchangeXml(xml))?.depth).toBe(MAX_OBJECT_DEPTH);
  });

  it('writes a model one level deeper to a file that nests too deep', () => {
    const xml = writeExchangeXml(deepModel(MAX_OBJECT_DEPTH + 1), { organizations: true });
    expect(depthOf(xml)).toBe(MAX_XML_DEPTH + 1);
    expect(nestsTooDeep(xml)).toBe(true);
  });
});
