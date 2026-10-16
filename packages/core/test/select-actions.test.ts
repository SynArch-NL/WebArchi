// Select Objects of Same Type and Select in Model Tree. Archi has no tests of
// SelectSameObjectTypeAction or SelectElementInTreeAction; these follow their code
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/). Archi's
// SelectAllActionTests runs against the diagram package's selectAll, in the notation package's
// scene of Archisurance.

import { describe, expect, it } from 'vitest';

import { modelTreeSelection, sameTypeSelection, type AnyDiagramModel } from '../src/index.ts';

type Fields = Record<string, unknown>;

const archimate = (id: string, concept: string, extra: Fields = {}): Fields => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  children: [],
  sourceConnections: [],
  ...extra,
});
const line = (id: string, source: string, target: string, relationship?: string): Fields => ({
  eClass: relationship === undefined ? 'DiagramModelConnection' : 'DiagramModelArchimateConnection',
  id,
  source,
  target,
  sourceConnections: [],
  ...(relationship === undefined ? {} : { archimateRelationship: relationship }),
});

const CLASSES: Record<string, string> = {
  actor1: 'BusinessActor',
  actor2: 'BusinessActor',
  specialActor: 'BusinessActor',
  role: 'BusinessRole',
  and: 'Junction',
  or: 'Junction',
  assignment1: 'AssignmentRelationship',
  assignment2: 'AssignmentRelationship',
  serving: 'ServingRelationship',
};
const classOf = (id: string) => CLASSES[id];

const VIEW = {
  eClass: 'ArchimateDiagramModel',
  id: 'view',
  children: [
    archimate('a', 'actor1', {
      children: [archimate('nested', 'actor2')],
      sourceConnections: [line('c1', 'a', 'r', 'assignment1')],
    }),
    archimate('r', 'role', { sourceConnections: [line('c2', 'r', 'n', 'serving')] }),
    archimate('s', 'specialActor', {
      sourceConnections: [line('c3', 's', 'r', 'assignment2')],
    }),
    archimate('j1', 'and'),
    archimate('j2', 'or'),
    {
      eClass: 'DiagramModelNote',
      id: 'n',
      content: 'A note',
      children: [],
      sourceConnections: [line('plain', 'n', 'g')],
    },
    {
      eClass: 'DiagramModelNote',
      id: 'legend',
      features: [{ eClass: 'Feature', name: 'legend', value: 'display=15' }],
      sourceConnections: [],
    },
    { eClass: 'DiagramModelGroup', id: 'g', name: 'Group', children: [], sourceConnections: [] },
    {
      eClass: 'DiagramModelReference',
      id: 'reference',
      referencedModel: 'other-view',
      sourceConnections: [],
    },
  ],
} as unknown as AnyDiagramModel;

describe('Select Objects of Same Type (SelectSameObjectTypeAction)', () => {
  it("selects every object of the concept's class, nested ones too, specialized or not", () => {
    expect(sameTypeSelection(VIEW, ['a'], classOf)).toEqual(['a', 'nested', 's']);
  });

  it('selects every connection of the relationship class', () => {
    expect(sameTypeSelection(VIEW, ['c3'], classOf)).toEqual(['c1', 'c3']);
  });

  it('matches both kinds of junction, and a legend with a note', () => {
    expect(sameTypeSelection(VIEW, ['j1'], classOf)).toEqual(['j1', 'j2']);
    expect(sameTypeSelection(VIEW, ['legend'], classOf)).toEqual(['n', 'legend']);
  });

  it('selects the types of every selected component together', () => {
    expect(sameTypeSelection(VIEW, ['r', 'c2', 'nested'], classOf)).toEqual([
      'a',
      'nested',
      'r',
      'c2',
      's',
    ]);
  });

  it('does nothing when only the selected component has its type', () => {
    expect(sameTypeSelection(VIEW, ['g'], classOf)).toEqual([]);
    expect(sameTypeSelection(VIEW, ['reference'], classOf)).toEqual([]);
    expect(sameTypeSelection(VIEW, [], classOf)).toEqual([]);
  });

  it('leaves out a hidden connection', () => {
    expect(sameTypeSelection(VIEW, ['c1'], classOf, (id) => id === 'c3')).toEqual([]);
  });
});

describe('Select in Model Tree (SelectElementInTreeAction)', () => {
  it('selects the concepts of objects and connections, and the views of view references', () => {
    expect(modelTreeSelection(VIEW, ['a', 'c1', 'reference'])).toEqual([
      'actor1',
      'assignment1',
      'other-view',
    ]);
  });

  it('selects the view itself from its background', () => {
    expect(modelTreeSelection(VIEW, ['view'])).toEqual(['view']);
  });

  it('has nothing for notes, groups, and plain connections, and takes a concept once', () => {
    expect(modelTreeSelection(VIEW, ['n', 'g', 'plain', 'legend'])).toEqual([]);
    const twice = {
      ...VIEW,
      children: [archimate('x', 'actor1'), archimate('y', 'actor1')],
    } as unknown as AnyDiagramModel;
    expect(modelTreeSelection(twice, ['x', 'y'])).toEqual(['actor1']);
  });
});
