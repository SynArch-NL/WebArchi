// @vitest-environment happy-dom

// The clipboard of copied components (clipboard.ts, Archi's LocalClipboard): one copy for the
// browser, which another tab sees, and the answer that Paste Special keeps (pasteSpecial.ts). What
// can be copied and pasted, and the offset of a paste, are tested with `@webarchi/editing`.

import type { CopySnapshot } from '@webarchi/app-api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clearCopy,
  copyToPaste,
  heldCopy,
  holdCopy,
  holdCopyOf,
  onCopyChange,
  setPasteOffset,
} from '../src/views/clipboard.ts';
import { lastPasteSpecial, rememberPasteSpecial } from '../src/views/pasteSpecial.ts';

const object = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: `concept-${id}`,
  bounds: { eClass: 'Bounds', x, y, width: 120, height: 55 },
  children: [],
  sourceConnections: [],
  ...extra,
});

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

  it.each([
    [
      'the next copy',
      () => {
        holdCopy(snapshot);
      },
    ],
    [
      'the next copy that is read',
      () => {
        void holdCopyOf(Promise.resolve(snapshot));
      },
    ],
    ['a cut in the model tree', clearCopy],
    [
      'a copy in another tab',
      () => {
        window.localStorage.setItem(
          'webarchi.clipboard',
          JSON.stringify({ snapshot, offset: { x: 0, y: 0 }, copy: 'other' }),
        );
        window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.clipboard' }));
      },
    ],
  ])(
    'gives a paste nothing after a copy that could not be read, until %s (#574)',
    async (_, next) => {
      holdCopy(snapshot);
      let fail: (reason: Error) => void = () => undefined;
      const copied = holdCopyOf(
        new Promise<CopySnapshot>((_resolve, reject) => {
          fail = reject;
        }),
      );
      const waits = copyToPaste();
      const reason = new Error('No answer');
      fail(reason);
      await expect(copied).rejects.toBe(reason);
      expect(await waits).toBeUndefined();
      // The copy held before is still here, so that a paste can say why it is not made; but it is not what the
      // user copied last, and another tab, or this one after a reload, does not find it.
      expect(heldCopy()?.snapshot.model).toBe('m1');
      expect(window.localStorage.getItem('webarchi.clipboard')).toBeNull();
      expect(await copyToPaste()).toBeUndefined();
      next();
      expect(await copyToPaste()).toBeDefined();
    },
  );

  it('leaves the copy of another tab when a copy here fails after it (#574)', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const copied = holdCopyOf(
      new Promise<CopySnapshot>((_resolve, reject) => {
        fail = reject;
      }),
    );
    const other = JSON.stringify({ snapshot, offset: { x: 0, y: 0 }, copy: 'other' });
    window.localStorage.setItem('webarchi.clipboard', other);
    window.dispatchEvent(new StorageEvent('storage', { key: 'webarchi.clipboard' }));
    fail(new Error('No answer'));
    await expect(copied).rejects.toThrow('No answer');
    expect(window.localStorage.getItem('webarchi.clipboard')).toBe(other);
    expect((await copyToPaste())?.held()?.copy).toBe('other');
  });

  it('gives the pastes that waited for a copy that one, also when a later one replaced it (#574)', async () => {
    holdCopy({ ...snapshot, model: 'older' });
    let answer: (read: CopySnapshot) => void = () => undefined;
    const replaced = holdCopyOf(
      new Promise<CopySnapshot>((resolve) => {
        answer = resolve;
      }),
    );
    const [first, second] = [copyToPaste(), copyToPaste()];
    await holdCopyOf(Promise.resolve({ ...snapshot, model: 'later' }));
    answer({ ...snapshot, model: 'replaced' });
    await replaced;

    expect((await first)?.held()?.snapshot.model).toBe('replaced');
    // Each paste moves the offset for the next one of the same copy, and not that of the copy held.
    (await first)?.setOffset({ x: 10, y: 10 });
    expect((await second)?.held()).toMatchObject({
      snapshot: { model: 'replaced' },
      offset: { x: 10, y: 10 },
    });
    expect(heldCopy()).toMatchObject({ snapshot: { model: 'later' }, offset: { x: 0, y: 0 } });
    expect((await copyToPaste())?.held()?.snapshot.model).toBe('later');
  });

  it('has a paste wait for the newest copy when the one before it fails meanwhile (#574)', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const older = holdCopyOf(
      new Promise<CopySnapshot>((_resolve, reject) => {
        fail = reject;
      }),
    );
    let answer: (read: CopySnapshot) => void = () => undefined;
    const newer = holdCopyOf(
      new Promise<CopySnapshot>((resolve) => {
        answer = resolve;
      }),
    );
    fail(new Error('No answer'));
    await expect(older).rejects.toThrow('No answer');
    const waits = copyToPaste();
    answer(snapshot);
    await newer;
    expect((await waits)?.held()?.snapshot.model).toBe(snapshot.model);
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

describe('Paste Special (PasteSpecialAction)', () => {
  it('offers a reference first, and then the answer chosen last', () => {
    expect(lastPasteSpecial()).toBe('reference');
    rememberPasteSpecial('duplicate');
    expect(lastPasteSpecial()).toBe('duplicate');
  });
});
