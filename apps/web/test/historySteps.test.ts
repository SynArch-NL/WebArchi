// What the views showed of the edits, as it is kept with each edit of the history (`historySteps.ts`,
// #566): how the open views follow the Undos and Redos is in `afterUndo.test.tsx`.

import type { Scene } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { ShownEdits } from '../src/editing/historySteps.ts';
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
