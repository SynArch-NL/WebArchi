// Copy, Cut, Paste, and Paste Special of a view (copy-paste.ts, Archi's CopyAction, CutAction,
// PasteAction, and PasteSpecialAction): what can be copied and pasted, the offset of each paste
// (CopySnapshot.calculateXYOffset), and what Cut deletes. The clipboard that holds a copy is the
// shell's.

import type { CopySnapshot } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { canCopySelection, canPasteInto, cutTargets, pasteOf } from '../src/copy-paste.ts';

const object = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: `concept-${id}`,
  bounds: { eClass: 'Bounds', x, y, width: 120, height: 55 },
  children: [],
  sourceConnections: [],
  ...extra,
});

const view = {
  eClass: 'ArchimateDiagramModel',
  id: 'view',
  children: [
    object('a', 100, 50, {
      sourceConnections: [
        { eClass: 'DiagramModelArchimateConnection', id: 'c', source: 'a', target: 'b' },
      ],
    }),
    object('b', 300, 200),
  ],
};

const snapshot: CopySnapshot = {
  model: 'm1',
  viewClass: 'ArchimateDiagramModel',
  objects: [object('a', 100, 50), object('b', 300, 200)],
  connections: [],
  concepts: [],
  profiles: [],
};

describe('copying (CopyAction)', () => {
  it('copies a selection with an object, not one of connections alone', () => {
    expect(canCopySelection(view, ['a'])).toBe(true);
    expect(canCopySelection(view, ['c'])).toBe(false);
    expect(canCopySelection(view, [])).toBe(false);
    expect(canCopySelection(undefined, ['a'])).toBe(false);
  });

  it('cuts the selected objects, not a selected connection between objects that stay', () => {
    expect(cutTargets(['a', 'c'], (id) => id !== 'c')).toEqual(['a']);
  });
});

describe('pasting (PasteAction, calculateXYOffset)', () => {
  it('pastes into a view of the class copied from', () => {
    const held = { snapshot, offset: { x: 0, y: 0 } };
    expect(canPasteInto(held, { eClass: 'ArchimateDiagramModel' }, 'm2')).toBe(true);
    expect(canPasteInto(held, { eClass: 'SketchModel' }, 'm1')).toBe(false);
    expect(canPasteInto(undefined, { eClass: 'ArchimateDiagramModel' }, 'm1')).toBe(false);
  });

  it('pastes a view reference only within its model', () => {
    const reference = {
      snapshot: {
        ...snapshot,
        objects: [{ eClass: 'DiagramModelReference', id: 'r', referencedModel: 'other' }],
      },
      offset: { x: 0, y: 0 },
    };
    expect(canPasteInto(reference, { eClass: 'ArchimateDiagramModel' }, 'm1')).toBe(true);
    expect(canPasteInto(reference, { eClass: 'ArchimateDiagramModel' }, 'm2')).toBe(false);
  });

  it('does not offer a paste of which no top-level object can be pasted (#361)', () => {
    // Two references to the view pasted into, with a connection between them: the connection
    // comes only with its ends, so the paste would add nothing.
    const references = {
      snapshot: {
        ...snapshot,
        objects: ['r1', 'r2'].map((id) => ({
          eClass: 'DiagramModelReference',
          id,
          referencedModel: 'view',
        })),
        connections: [{ eClass: 'DiagramModelConnection', id: 'c', source: 'r1', target: 'r2' }],
      },
      offset: { x: 0, y: 0 },
    };
    const target = { eClass: 'ArchimateDiagramModel', id: 'view' };
    expect(canPasteInto(references, target, 'm1')).toBe(false);
    expect(canPasteInto(references, { ...target, id: 'another' }, 'm1')).toBe(true);
    expect(canPasteInto(references, { ...target, id: 'another' }, 'm2')).toBe(false);
  });

  it('moves every paste without a point by another 10', () => {
    const first = pasteOf({ snapshot, offset: { x: 0, y: 0 } }, 'view', undefined);
    const second = pasteOf({ snapshot, offset: first.offset }, 'view', undefined);

    expect(first.operation).toMatchObject({
      type: 'paste',
      view: 'view',
      offset: { x: 10, y: 10 },
    });
    expect(second.offset).toEqual({ x: 20, y: 20 });
  });

  it('puts the top left of the copy at the point pressed', () => {
    const pasted = pasteOf({ snapshot, offset: { x: 20, y: 20 } }, 'view', { x: 400, y: 400 });

    expect(pasted.offset).toEqual({ x: 300, y: 350 });
  });

  it('asks for Paste Special as chosen', () => {
    const pasted = pasteOf({ snapshot, offset: { x: 0, y: 0 } }, 'view', undefined, 'duplicate');
    expect(pasted.operation).toMatchObject({ special: 'duplicate' });
  });
});
