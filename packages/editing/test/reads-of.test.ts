// The table of what an edit can have changed (performance plan, phase C): the operations of one
// view read that view alone, a move confirms its gesture, a compound takes the union, and what the
// table does not decide reads everything but the images. Another tab's operation, known by the
// types of its parts alone (ADR-0019), reads every view and confirms no gesture.

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import {
  READ_KINDS,
  READS_OF,
  readsChangedBy,
  readsChangedByAll,
  readsChangedByTypes,
} from '../src/reads-of.ts';

type Single = Exclude<Operation, { type: 'compound' }>;
const expected = 'v1';
const setBounds: Extract<Single, { type: 'setBounds' }> = {
  type: 'setBounds',
  changes: [
    {
      target: { kind: 'component', id: 'o1' },
      expected,
      bounds: { x: 0, y: 0, width: 10, height: 10 },
    },
  ],
};
const rename: Operation = {
  type: 'rename',
  target: { kind: 'concept', id: 'c1' },
  name: 'New',
  expected,
};

describe('what an edit can have changed', () => {
  it('reads the view alone after a move, with the label previews in it, which confirms its gesture', () => {
    const reads = readsChangedBy(setBounds);
    expect([...reads.kinds]).toEqual(['view', 'componentLabelPreview']);
    expect(reads.ownViewOnly).toBe(true);
    expect(reads.confirmsGesture).toBe(true);
  });

  it('reads the view alone after a change of its connection router, without a gesture', () => {
    const reads = readsChangedBy({
      type: 'setConnectionRouter',
      target: { kind: 'view', id: 'v1' },
      expected,
      connectionRouterType: 2,
    });
    expect([...reads.kinds]).toEqual(['view', 'componentLabelPreview']);
    expect(reads.confirmsGesture).toBe(false);
  });

  it('reads the model and the labels after a change of its purpose, which an expression can show', () => {
    const reads = readsChangedBy({
      type: 'setPurpose',
      purpose: 'p',
      expected,
    } as unknown as Operation);
    expect(reads.kinds.has('model')).toBe(true);
    expect(reads.kinds.has('view')).toBe(true);
    expect(reads.kinds.has('folderLabelPreview')).toBe(true);
  });

  it('reads the tree too after a change of a viewpoint, which a folder expression can show', () => {
    const reads = readsChangedBy({
      type: 'setViewpoint',
      target: { kind: 'view', id: 'v1' },
      expected,
      viewpoint: 'layered',
    } as unknown as Operation);
    expect(reads.kinds.has('folder')).toBe(true);
    expect(reads.kinds.has('folderLabelPreview')).toBe(true);
    expect(reads.kinds.has('images')).toBe(false);
  });

  it('reads the image list too when a format sets or takes away an image', () => {
    const withImage = readsChangedBy({
      type: 'setFormat',
      target: { kind: 'component', id: 'o1' },
      expected,
      formats: { imagePath: null },
    } as unknown as Operation);
    expect([...withImage.kinds]).toEqual(['view', 'componentLabelPreview', 'imageList']);
    expect(withImage.ownViewOnly).toBe(true);
    const colour = readsChangedBy({
      type: 'setFormat',
      target: { kind: 'component', id: 'o1' },
      expected,
      formats: { fillColor: '#ffffff' },
    } as unknown as Operation);
    expect([...colour.kinds]).toEqual(['view', 'componentLabelPreview']);
  });

  it('reads everything but the images after a component is added, as its concept is then used in views', () => {
    const reads = readsChangedBy({
      type: 'addComponents',
      target: { kind: 'view', id: 'v1' },
      expected,
      components: [],
    } as unknown as Operation);
    expect(reads.kinds.has('tree')).toBe(true);
    expect(reads.kinds.has('relations')).toBe(true);
    expect(reads.kinds.has('images')).toBe(false);
  });

  it('reads everything but the images after a rename', () => {
    const reads = readsChangedBy(rename);
    expect(reads.kinds.has('tree')).toBe(true);
    expect(reads.kinds.has('view')).toBe(true);
    expect(reads.kinds.has('images')).toBe(false);
    expect(reads.ownViewOnly).toBe(false);
    expect(reads.confirmsGesture).toBe(false);
  });

  it('reads the images too after an import, which can put other bytes under a path', () => {
    const reads = readsChangedBy({
      type: 'importModel',
      model: { eClass: 'ArchimateModel' },
      update: false,
    } as unknown as Operation);
    expect(reads.kinds.has('images')).toBe(true);
    expect(reads.kinds.size).toBe(READ_KINDS.length);
  });

  it('decides by the target where one operation serves a note and a concept', () => {
    const note = readsChangedBy({
      type: 'setContent',
      target: { kind: 'component', id: 'n1' },
      content: 'text',
      expected,
    });
    expect([...note.kinds]).toEqual(['view', 'componentLabelPreview']);
    expect(note.ownViewOnly).toBe(true);
    const folder = readsChangedBy({
      type: 'setLabelExpression',
      target: { kind: 'folder', id: 'f1' },
      expression: '${name}',
      expected,
    });
    expect(folder.kinds.has('tree')).toBe(true);
  });

  it('takes the union for a compound: a move with a relationship reads everything', () => {
    const reads = readsChangedBy({
      type: 'compound',
      operations: [
        setBounds,
        {
          type: 'createRelationship',
          relationshipType: 'ServingRelationship',
          source: { kind: 'concept', id: 'c1' },
          target: { kind: 'concept', id: 'c2' },
        } as unknown as Single,
      ],
    });
    expect(reads.kinds.has('relations')).toBe(true);
    expect(reads.kinds.has('view')).toBe(true);
    expect(reads.ownViewOnly).toBe(false);
    expect(reads.confirmsGesture).toBe(false);
  });

  it('keeps a compound of moves within the view, confirming the gesture', () => {
    const reads = readsChangedBy({ type: 'compound', operations: [setBounds, setBounds] });
    expect([...reads.kinds]).toEqual(['view', 'componentLabelPreview']);
    expect(reads.ownViewOnly).toBe(true);
    expect(reads.confirmsGesture).toBe(true);
  });

  it('reads everything for a type it does not know, as from a newer app-api', () => {
    const reads = readsChangedBy({ type: 'somethingNew' } as unknown as Operation);
    expect(reads.kinds.size).toBe(READ_KINDS.length);
  });

  it('joins nothing into nothing that confirms a gesture', () => {
    expect(readsChangedByAll([]).confirmsGesture).toBe(false);
  });

  it('has a decision for every operation type the client knows', () => {
    expect(Object.keys(READS_OF).length).toBeGreaterThan(40);
  });
});

describe("what another tab's operation can have changed, from its types", () => {
  it('reads every view after a move, and confirms no gesture of this tab', () => {
    const reads = readsChangedByTypes(['setBounds']);
    expect([...reads.kinds]).toEqual(['view', 'componentLabelPreview']);
    expect(reads.ownViewOnly).toBe(false);
    expect(reads.confirmsGesture).toBe(false);
  });

  it('takes the union of the parts of a compound', () => {
    const reads = readsChangedByTypes(['setBounds', 'setArmSettings']);
    expect([...reads.kinds].sort()).toEqual(['componentLabelPreview', 'model', 'view']);
  });

  it('reads everything but the images for a decision that depends on the target', () => {
    for (const type of ['setContent', 'setFormat', 'setLabelExpression']) {
      const reads = readsChangedByTypes([type]);
      expect(reads.kinds.has('images'), type).toBe(false);
      expect(reads.kinds.size, type).toBe(READ_KINDS.length - 1);
    }
  });

  it('reads the kinds of the edit itself for every type with a fixed decision', () => {
    for (const [type, entry] of Object.entries(READS_OF)) {
      if (typeof entry === 'function') {
        continue;
      }
      const own = readsChangedBy({ type } as unknown as Operation);
      expect([...readsChangedByTypes([type]).kinds], type).toEqual([...own.kinds]);
    }
  });

  it('reads everything for a type it does not know, and for no type at all', () => {
    expect(readsChangedByTypes(['somethingNew']).kinds.size).toBe(READ_KINDS.length);
    expect(readsChangedByTypes([]).kinds.size).toBe(READ_KINDS.length);
  });
});
