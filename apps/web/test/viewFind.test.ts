// What a replace in a view changes (DiagramEditorFindReplaceProvider.createCommand): the content of
// a note, the name of a concept or of a referenced view, or the component's own name, each once.

import type { AnyDiagramModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { FindParameters } from '../src/workbench/findReplace.ts';
import { findSourceOf, viewReplacements } from '../src/workbench/views/viewFind.ts';

const view = {
  eClass: 'ArchimateDiagramModel',
  id: 'v',
  name: 'Sales view',
  children: [
    {
      eClass: 'DiagramModelArchimateObject',
      id: 'o1',
      archimateElement: 'e1',
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'c1',
          archimateRelationship: 'r1',
          source: 'o1',
          target: 'o2',
        },
        {
          eClass: 'DiagramModelConnection',
          id: 'c2',
          name: 'sales flow',
          source: 'o1',
          target: 'n1',
        },
      ],
    },
    { eClass: 'DiagramModelArchimateObject', id: 'o2', archimateElement: 'e1' },
    { eClass: 'DiagramModelNote', id: 'n1', content: 'Sales\nand more sales' },
    {
      eClass: 'DiagramModelGroup',
      id: 'g1',
      name: 'Sales group',
      children: [{ eClass: 'DiagramModelReference', id: 'ref1', referencedModel: 'v2' }],
    },
    { eClass: 'DiagramModelArchimateObject', id: 'o3', archimateElement: 'e2' },
  ],
} as unknown as AnyDiagramModel;

const source = findSourceOf(
  {
    concepts: [
      { id: 'e1', kind: 'element', type: 'BusinessActor', name: 'Sales desk', label: 'Sales desk' },
      { id: 'e2', kind: 'element', type: 'BusinessRole', name: 'Wholesales', label: 'Wholesales' },
      {
        id: 'r1',
        kind: 'relationship',
        type: 'ServingRelationship',
        name: 'sales',
        label: 'sales',
      },
    ],
    views: [
      { id: 'v2', type: 'ArchimateDiagramModel', name: 'Sales detail', label: 'Sales detail' },
    ],
  },
  (id) => id === 'c1',
);

const parameters = (overrides: Partial<FindParameters> = {}): FindParameters => ({
  text: 'sales',
  replace: 'Orders',
  forward: true,
  caseSensitive: false,
  wholeWord: false,
  includeFolders: false,
  includeRelations: true,
  ...overrides,
});
const ALL = ['o1', 'c1', 'c2', 'o2', 'n1', 'g1', 'ref1', 'o3'];

describe('the replacements of a view', () => {
  it('changes what each component shows, a concept shown twice once, and no hidden connection', () => {
    expect(viewReplacements(view, ALL, source, parameters())).toEqual([
      { target: { kind: 'concept', id: 'e1' }, field: 'name', value: 'Orders desk' },
      { target: { kind: 'component', id: 'c2' }, field: 'name', value: 'Orders flow' },
      {
        target: { kind: 'component', id: 'n1' },
        field: 'content',
        value: 'Orders\nand more Orders',
      },
      { target: { kind: 'component', id: 'g1' }, field: 'name', value: 'Orders group' },
      { target: { kind: 'view', id: 'v2' }, field: 'name', value: 'Orders detail' },
      { target: { kind: 'concept', id: 'e2' }, field: 'name', value: 'WholeOrders' },
    ]);
  });

  it('takes only whole words with Whole Word, and the case with Case Sensitive', () => {
    expect(
      viewReplacements(view, ALL, source, parameters({ wholeWord: true })).map(
        (each) => each.target.id,
      ),
    ).toEqual(['e1', 'c2', 'n1', 'g1', 'v2']);
    expect(
      viewReplacements(view, ALL, source, parameters({ caseSensitive: true })).map(
        (each) => each.target.id,
      ),
    ).toEqual(['c2', 'n1', 'e2']);
  });

  it('leaves out what does not match or would not change', () => {
    expect(viewReplacements(view, ['o3'], source, parameters({ text: 'desk' }))).toEqual([]);
    expect(viewReplacements(view, ['o1'], source, parameters({ replace: 'Sales' }))).toEqual([]);
    // Another case is another text.
    expect(viewReplacements(view, ['o1'], source, parameters({ replace: 'sales' }))).toEqual([
      { target: { kind: 'concept', id: 'e1' }, field: 'name', value: 'sales desk' },
    ]);
    expect(viewReplacements(view, ['missing'], source, parameters())).toEqual([]);
  });
});
