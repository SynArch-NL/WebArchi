import { describe, expect, it } from 'vitest';

import {
  compareTreeNodes,
  defaultName,
  relationshipTreeText,
  sortTreeNodes,
  treeLabel,
  type TreeSortKey,
} from '../src/index.ts';

describe('treeLabel', () => {
  it('is the name, or the default name of the class when the name is empty', () => {
    expect(treeLabel('BusinessActor', 'Customer')).toBe('Customer');
    expect(treeLabel('BusinessActor', '')).toBe('Business Actor');
    expect(treeLabel('AssignmentRelationship', undefined)).toBe('Assignment relation');
    expect(treeLabel('Folder', '')).toBe('Folder');
    expect(treeLabel('ArchimateDiagramModel', '')).toBe('View');
    expect(treeLabel('SketchModel', '')).toBe('Sketch');
    expect(treeLabel('CanvasModel', '')).toBe('Canvas');
  });

  it('replaces line breaks with one space, as Archi normalises them', () => {
    // StringUtilsTests.testNormaliseNewLineCharacters in Archi.
    expect(treeLabel('BusinessActor', 'Hello\r\n\r\n\r\nWorld')).toBe('Hello World');
    expect(treeLabel('BusinessActor', 'A\rB\nC')).toBe('A B C');
  });

  it('keeps a name of spaces, which Archi does not treat as empty', () => {
    expect(treeLabel('BusinessActor', ' ')).toBe(' ');
  });

  it('has no default name for a class without one', () => {
    expect(defaultName('DiagramModelBendpoint')).toBe('');
  });
});

describe('relationshipTreeText', () => {
  it('adds the labels of both ends', () => {
    expect(relationshipTreeText('Assignment relation', 'Customer', 'Insurant')).toBe(
      'Assignment relation (Customer - Insurant)',
    );
  });
});

describe('the order of the model tree', () => {
  const node = (
    label: string,
    position: number,
    kind: 'folder' | 'user folder' | 'other' = 'other',
  ): TreeSortKey & { name: string } => ({
    name: label,
    label,
    position,
    isFolder: kind !== 'other',
    isUserFolder: kind === 'user folder',
  });

  it('puts folders before other nodes', () => {
    expect(compareTreeNodes(node('Z', 1, 'user folder'), node('A', 0))).toBeLessThan(0);
    expect(compareTreeNodes(node('A', 0), node('Z', 1, 'user folder'))).toBeGreaterThan(0);
  });

  it('keeps the top-level folders in model order and sorts user folders by label', () => {
    const topLevel = [
      node('Strategy', 0, 'folder'),
      node('Business', 1, 'folder'),
      node('Application', 2, 'folder'),
    ];
    expect(sortTreeNodes(topLevel).map((item) => item.name)).toEqual([
      'Strategy',
      'Business',
      'Application',
    ]);
    const subfolders = [node('Processes', 0, 'user folder'), node('Actors', 1, 'user folder')];
    expect(sortTreeNodes(subfolders).map((item) => item.name)).toEqual(['Actors', 'Processes']);
  });

  it('sorts other nodes by label with a collator, and keeps the model order for equal labels', () => {
    const nodes = [
      node('customer', 0),
      node('Bank', 1),
      node('Customer', 2),
      node('Ärzte', 3),
      node('Bank', 4),
    ];
    expect(sortTreeNodes(nodes).map((item) => `${item.name}@${String(item.position)}`)).toEqual([
      'Ärzte@3',
      'Bank@1',
      'Bank@4',
      'customer@0',
      'Customer@2',
    ]);
  });

  it('does not change the array it sorts', () => {
    const nodes = [node('B', 0), node('A', 1)];
    sortTreeNodes(nodes);
    expect(nodes.map((item) => item.name)).toEqual(['B', 'A']);
  });
});
