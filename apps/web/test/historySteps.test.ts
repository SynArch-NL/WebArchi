// What the views showed of the edits, as it is kept with each edit of the history (`historySteps.ts`,
// #566), and which views follow a step, with what it counts for the reads of all of them (#599). How the
// open views show the Undos and Redos is in `afterUndo.test.tsx`, and a view that opens meanwhile in
// `viewOpenedAgain.test.tsx` and `unseenQuestions.test.tsx`.

import { EditsMade, ViewReads, type EditOutcome } from '@webarchi/editing';
import type { Scene } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { HistorySteps, ShownEdits, type HistoryView } from '../src/editing/historySteps.ts';
import type { ShownChange } from '../src/views/sceneChange.ts';
import type { OnScene } from '../src/views/viewEdits.ts';

describe('what the views showed of the edits (#566)', () => {
  const change: ShownChange = {
    scene: {
      viewId: 'v',
      ids: [],
      before: { objects: new Map(), children: new Map(), connections: new Map() },
      after: { objects: new Map(), children: new Map(), connections: new Map() },
    },
    stored: { before: { sizes: new Map() }, after: { sizes: new Map() } },
    versions: new Map(),
  };

  it('is kept by the key of the edit, without the scene to go back to that its view hands over', () => {
    const kept = new ShownEdits();
    const [edit, other] = [{}, {}];
    const before = { viewId: 'v', objects: [], connections: [] } as unknown as Scene;
    const shown: OnScene = { before, stored: { sizes: new Map() }, connections: ['c'], change };
    kept.keep(edit, shown);
    expect(kept.of(edit)).toEqual({ connections: ['c'], change });
    expect(kept.of(other)).toBeUndefined();
    const nothing: OnScene = { before };
    kept.keep(other, nothing);
    expect(kept.of(other)).toEqual({});
  });
});

describe('the views that follow an Undo or a Redo (#566, #599)', () => {
  /** The steps, what the reads of every view share, and what each view heard, in its order. */
  const start = () => {
    let at = 0;
    const everyView = new EditsMade(() => (at += 1));
    const heard: string[] = [];
    const view = (name: string): HistoryView => ({
      group: `view:${name}`,
      follow: () => {
        heard.push(`${name} follows`);
        return {
          expect: () => heard.push(`${name} expects`),
          begin: () => heard.push(`${name} begins`),
          shown: () => [],
          end: (outcome: EditOutcome) => heard.push(`${name} ends ${outcome}`),
        };
      },
    });
    const steps = new HistorySteps(() => undefined, everyView);
    return { steps, reads: new ViewReads(() => at, everyView), heard, view };
  };

  it('are those that are open as it is asked for, and those that open before it ended', () => {
    const { steps, heard, view } = start();
    steps.open(view('open'));
    const step = steps.asked();
    steps.open(view('opened'));
    step.expect(undefined);
    step.end('stored');
    steps.open(view('late'));
    expect(heard).toEqual([
      'open follows',
      'opened follows',
      'open expects',
      'opened expects',
      'open ends stored',
      'opened ends stored',
    ]);
  });

  it('show no read from when it is handed over until one that began after its answer', () => {
    const { steps, reads } = start();
    const step = steps.asked();
    // It waits for its turn: nothing of it is stored.
    expect(reads.shows(0)).toBe(true);
    step.expect(undefined);
    expect(reads.shows(0)).toBe(false);
    step.end('stored', 5);
    expect(reads.shows(4)).toBe(false);
    expect(reads.shows(5)).toBe(true);
  });

  it.each(['refused', 'dropped'] as const)(
    'show what was read before one that is %s',
    (outcome) => {
      const { steps, reads } = start();
      const step = steps.asked();
      step.expect(undefined);
      step.end(outcome, 5);
      expect(reads.shows(0)).toBe(true);
    },
  );

  it('wait for a read after one that may have been stored, and are not frozen by it', () => {
    const { steps, reads } = start();
    const step = steps.asked();
    step.expect(undefined);
    step.end('unknown', 5);
    expect(reads.shows(4)).toBe(false);
    expect(reads.isBlocked()).toBe(false);
  });

  it('count one that ends before it is handed over for nothing', () => {
    const { steps, reads } = start();
    steps.asked().end('dropped');
    expect(reads.edits()).toBe(0);
    expect(reads.shows(0)).toBe(true);
  });
});
