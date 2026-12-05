// A graph that ELK's layered layout takes seconds and some hundreds of megabytes for, for the
// tests of the limits of a layout (#294): as a graph for the layout itself, and as a model whose
// generated view is that graph.

import { addDefaultFolders, createObject, type ArchimateModel } from '@webarchi/core';

import type { LayoutEdge, LayoutNode } from '../src/models/layout.ts';

const COUNT = 200;
const nodeId = (index: number) => `n${String(index)}`;

/**
 * A chain of 200 objects with 201 more relationships that reach far along it, each crossing most
 * of the layers: 5 s and more, and more than 256 MiB, measured.
 */
export function slowGraph(): { nodes: LayoutNode[]; edges: LayoutEdge[] } {
  const nodes = Array.from({ length: COUNT }, (_, index) => ({
    id: nodeId(index),
    width: 120,
    height: 55,
  }));
  const edges = Array.from({ length: 2 * COUNT }, (_, index) =>
    index < COUNT - 1
      ? { id: `e${String(index)}`, source: nodeId(index), target: nodeId(index + 1) }
      : {
          id: `e${String(index)}`,
          source: nodeId((index * 7) % (COUNT / 4)),
          target: nodeId(COUNT - 1 - ((index * 11) % (COUNT / 4))),
        },
  );
  return { nodes, edges };
}

/** A model of 200 business actors with the associations of {@link slowGraph} between them. */
export function slowModel(): { model: ArchimateModel; elements: string[] } {
  const { nodes, edges } = slowGraph();
  const empty = addDefaultFolders(createObject('ArchimateModel', { id: 'slow', name: 'Slow' }));
  const model = {
    ...empty,
    folders: empty.folders.map((folder) => ({
      ...folder,
      elements:
        folder.type === 'business'
          ? nodes.map(({ id }) => createObject('BusinessActor', { id, name: id }))
          : folder.type === 'relations'
            ? edges.map(({ id, source, target }) =>
                createObject('AssociationRelationship', { id, source, target }),
              )
            : folder.elements,
    })),
  };
  return { model, elements: nodes.map(({ id }) => id) };
}
