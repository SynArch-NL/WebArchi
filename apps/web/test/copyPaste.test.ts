// @vitest-environment happy-dom

// Copy, Cut, Paste, and Paste Special of a view (copyPaste.ts) on the clipboard of clipboard.ts:
// what can be copied and pasted, the offset of each paste (CopySnapshot.calculateXYOffset), what
// Cut deletes, the clipboard that another tab sees, and the answer that Paste Special keeps.

import type { CopySnapshot } from '@webarchi/app-api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearCopy,
  heldCopy,
  holdCopy,
  holdCopyOf,
  onCopyChange,
  setPasteOffset,
} from '../src/workbench/clipboard.ts';
import {
  canCopySelection,
  canPasteInto,
  cutTargets,
  lastPasteSpecial,
  pasteOf,
  rememberPasteSpecial,
} from '../src/workbench/views/copyPaste.ts';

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

afterEach(() => {
  clearCopy();
  window.localStorage.clear();
});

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

describe('the clipboard (LocalClipboard)', () => {
  it('holds one copy, with no offset yet, and tells who listens', () => {
    const changes: (string | undefined)[] = [];
    const stop = onCopyChange(() => {
      changes.push(heldCopy()?.snapshot.model);
    });
    holdCopy(snapshot);
    setPasteOffset({ x: 10, y: 10 });
    clearCopy();
    stop();

    expect(changes).toEqual(['m1', 'm1', undefined]);
  });

  it('keeps the copy in the browser, where another tab finds it', () => {
    holdCopy(snapshot);
    const stored = JSON.parse(window.localStorage.getItem('webarchi.clipboard') ?? '{}') as {
      snapshot?: CopySnapshot;
      offset?: unknown;
    };
    expect(stored.snapshot?.model).toBe('m1');
    expect(stored.offset).toEqual({ x: 0, y: 0 });
  });

  it('keeps the copy started last, also when an earlier one answers after it', async () => {
    let answerFirst: (value: CopySnapshot) => void = () => undefined;
    const first = holdCopyOf(
      new Promise<CopySnapshot>((resolve) => {
        answerFirst = resolve;
      }),
    );
    await holdCopyOf(Promise.resolve({ ...snapshot, model: 'second' }));
    answerFirst({ ...snapshot, model: 'first' });
    await first;
    expect(heldCopy()?.snapshot.model).toBe('second');

    // A copy that answers after the clipboard was emptied, as a cut in the tree empties it.
    let answerLate: (value: CopySnapshot) => void = () => undefined;
    const late = holdCopyOf(
      new Promise<CopySnapshot>((resolve) => {
        answerLate = resolve;
      }),
    );
    clearCopy();
    answerLate({ ...snapshot, model: 'late' });
    await late;
    expect(heldCopy()).toBeUndefined();
  });

  it('keeps a copy made in another tab over one that was still being read here, not over a paste there', async () => {
    const otherTab = (offset: { x: number; y: number }) => {
      window.localStorage.setItem(
        'webarchi.clipboard',
        JSON.stringify({ snapshot: { ...snapshot, model: 'other tab' }, offset, copy: 'other' }),
      );
      window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.clipboard' }));
    };

    // Another tab copies while this tab's copy is still being read (review by Codex).
    let answerEarlier: (value: CopySnapshot) => void = () => undefined;
    const earlier = holdCopyOf(
      new Promise<CopySnapshot>((resolve) => {
        answerEarlier = resolve;
      }),
    );
    otherTab({ x: 0, y: 0 });
    answerEarlier({ ...snapshot, model: 'this tab, earlier' });
    await earlier;
    expect(heldCopy()?.snapshot.model).toBe('other tab');

    // A paste in the other tab only moves the offset of its copy: a copy here that began after it
    // still wins.
    let answerLater: (value: CopySnapshot) => void = () => undefined;
    const later = holdCopyOf(
      new Promise<CopySnapshot>((resolve) => {
        answerLater = resolve;
      }),
    );
    otherTab({ x: 10, y: 10 });
    answerLater({ ...snapshot, model: 'this tab, later' });
    await later;
    expect(heldCopy()?.snapshot.model).toBe('this tab, later');
  });

  it('leaves no older copy in the browser when a copy does not fit there', () => {
    holdCopy(snapshot);
    const setItem = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    try {
      holdCopy({ ...snapshot, model: 'large' });
    } finally {
      setItem.mockRestore();
    }
    // This tab keeps the large copy; another tab finds none, rather than the one before it.
    expect(heldCopy()?.snapshot.model).toBe('large');
    expect(window.localStorage.getItem('webarchi.clipboard')).toBeNull();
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

describe('Paste Special (PasteSpecialAction)', () => {
  it('offers a reference first, and then the answer chosen last', () => {
    expect(lastPasteSpecial()).toBe('reference');
    rememberPasteSpecial('duplicate');
    expect(lastPasteSpecial()).toBe('duplicate');
  });
});
