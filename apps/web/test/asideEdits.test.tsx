// @vitest-environment happy-dom

// The edits of a view that asks a question behind another tab step aside (#567): the edit that asks and
// the later ones of its view. To everything else they are then as if they were not asked for yet, and with
// the answer they are asked for again, at the end of the line. What happens elsewhere meanwhile is held to
// that here: an Undo or a Redo, also one that is refused, an earlier edit of the same view, and what goes by
// what waits. That the line never stops, whatever two views ask for, is in `lineOfTwoViews.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CopySnapshot,
  Operation,
  OperationRequest,
  OperationResult,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, onTestFinished } from 'vitest';

import {
  useEditingActions,
  useEditingRest,
  type AskedEdit,
  type EditingActions,
} from '../src/editing/EditingContext.tsx';
import { OpenModel } from '../src/model/OpenModel.tsx';
import { clearCopy } from '../src/views/clipboard.ts';
import { useBrowserDialogs } from './browserDialogs.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { conflictError } from './fixtures/operations.ts';
import { gate } from './gate.ts';
import {
  AFTER,
  bringToFront,
  canvas,
  click,
  drag,
  drawnAt,
  drop,
  FIRST,
  host,
  nextTask,
  OUTSIDE,
  storedAndRead,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { renderWithProviders, server } from './render.tsx';
import {
  answerOther,
  asking,
  clickOther,
  dragOther,
  found,
  LAYERED_NAME,
  messages,
  nestOther,
  openBoth,
  OTHER_NAME,
  settle,
  showLayered,
  showOther,
} from './secondView.ts';
import type { StoredView } from './storedView.ts';
import {
  ARM,
  association,
  holdClient,
  MAGIC_OF_SERVICES,
  nest,
  NEW_CONNECTION,
  RECONNECT,
  reconnects,
  SERVING,
  useTool,
} from './viewQuestions.ts';

useLayeredView();
useBrowserDialogs();

/** Answers a question in the view in front. */
const answer = async (title: string, name: string) => {
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name }),
  );
};
/** Answers the relationships of a concept once the gate is opened: none. */
const holdRelationsOf = (concept: string) => {
  const read = gate();
  server.use(
    http.get(`*/api/models/:modelId/concepts/${concept}/relations`, async () => {
      await read.passed;
      return HttpResponse.json({ items: [] });
    }),
  );
  return read;
};
/**
 * Asks ARM's question for a nesting of the Layered View behind the other tab, after `before` was stored and
 * read; `after` is made right after the nesting.
 */
const askBehind = async (before?: () => void, after: () => void = () => undefined) => {
  const reads = gate();
  const stored = await openBoth(reads);
  if (before !== undefined) {
    await storedAndRead(stored, before);
  }
  const was = drawnAt(THIRD);
  nest();
  const nested = drawnAt(THIRD);
  after();
  await showOther();
  reads.open();
  await found(LAYERED_NAME);
  return { stored, was, nested };
};
const statuses = (stored: StoredView, ...expected: readonly number[]) =>
  waitFor(() => {
    expect(stored.statuses).toEqual(expected);
  });

describe('an Undo waits for what is before it in the line, and for nothing else (#567)', () => {
  it('not for an edit made in another view behind it, which waits for the Undo itself', async () => {
    const reads = gate();
    reads.open();
    const stored = await openBoth(reads);
    const ofOther = answerOther();
    await showOther();
    useTool('Format Painter (empty)');
    clickOther(80);
    await screen.findByRole('button', { name: 'Format Painter (primed)' });
    await showLayered();
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE);
    undo();
    await showOther();
    clickOther(340);
    await act(nextTask);
    expect([stored.sent, ofOther]).toEqual([[], []]);
    ofDropped.open();
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['addComponents', 'delete']);
    await waitFor(() => {
      expect(ofOther).toHaveLength(1);
    });
    // The line goes on after that.
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(2);
    });
    await settle();
  });

  it('nor for an earlier edit of the view that asks, which is stored in its place meanwhile', async () => {
    const [reads, ofClient] = [gate(), gate()];
    const stored = await openBoth(reads);
    const ofOther = answerOther();
    holdClient(ofClient);
    const ofDropped = holdRelationsOf('1202');
    drop('1202', OUTSIDE);
    NEW_CONNECTION.ask();
    await showOther();
    ofClient.open();
    await found(LAYERED_NAME);
    dragOther();
    await act(nextTask);
    expect([stored.sent, ofOther]).toEqual([[], []]);
    ofDropped.open();
    await statuses(stored, 200);
    undo();
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(3);
    });
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    await answer(NEW_CONNECTION.title, 'New');
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['addComponents', 'compound']);
    await settle();
  });

  it('nor does a paste before the edit that asks wait for the answer', async () => {
    onTestFinished(clearCopy);
    const reads = gate();
    const stored = await openBoth(reads);
    const copied = gate();
    server.use(
      http.post('*/api/models/:modelId/views/:viewId/snapshot', async () => {
        await copied.passed;
        return HttpResponse.json({
          model: fixtures.MODEL_ID,
          viewClass: 'ArchimateDiagramModel',
          objects: [
            {
              eClass: 'DiagramModelNote',
              id: 'copied-note',
              content: 'A note',
              bounds: { eClass: 'Bounds', x: 0, y: 0, width: 80, height: 60 },
            },
          ],
          connections: [],
          concepts: [],
          profiles: [],
        } satisfies CopySnapshot);
      }),
    );
    click(FIRST);
    fireEvent.keyDown(host(), { key: 'c', ctrlKey: true });
    fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
    MAGIC_OF_SERVICES.ask();
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    copied.open();
    await statuses(stored, 200);
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    fireEvent.keyDown(await screen.findByRole('menu', { name: 'Magic Connector' }), {
      key: 'Escape',
    });
    await settle();
    expect(stored.statuses).toEqual([200]);
  });
});

describe('an Undo made elsewhere while a view asks behind another tab (#567)', () => {
  const moveThird = () => {
    drag(THIRD, 8, 6);
  };

  it('is done before the edits that wait there, which the view shows on what it leaves', async () => {
    const { stored, was, nested } = await askBehind(moveThird);
    undo();
    await statuses(stored, 200, 200);
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    // The nesting comes after the Undo of the move, so it is where the user left it.
    expect(drawnAt(THIRD)).toBe(nested);
    const reads = stored.holdReads();
    await answer(ARM.title, 'None');
    await act(nextTask);
    // A drag before the view is read again is of the figure as it is stored then.
    drag(THIRD, 8, 6);
    const dragged = drawnAt(THIRD);
    await statuses(stored, 200, 200, 200, 200);
    reads.open();
    await settle();
    expect(drawnAt(THIRD)).toBe(dragged);
    undo();
    await waitFor(() => {
      expect(drawnAt(THIRD)).toBe(nested);
    });
    await statuses(stored, 200, 200, 200, 200, 200);
    // And the Undo of the nesting goes back to what the Undo of the move left, not to the move.
    undo();
    await statuses(stored, 200, 200, 200, 200, 200, 200);
    expect(drawnAt(THIRD)).not.toBe(was);
    const left = drawnAt(THIRD);
    await settle();
    expect(drawnAt(THIRD)).toBe(left);
  });

  it.each(['refused', 'lost'] as const)(
    'and %s takes nothing away of what waits there: the question stays, and its edit is stored with the answer',
    async (outcome) => {
      const { stored, nested } = await askBehind(moveThird);
      if (outcome === 'refused') {
        stored.refuse('setBounds');
      } else {
        stored.loseAnswer('setBounds');
      }
      undo();
      await waitFor(() => {
        expect(messages()).toHaveLength(2);
      });
      await settle();
      expect(messages().join(' ')).not.toContain('was not done either');
      expect(asking(LAYERED_NAME)).toBeDefined();
      await showLayered();
      await screen.findByRole('dialog', { name: ARM.title });
      expect(drawnAt(THIRD)).toBe(nested);
      await answer(ARM.title, 'None');
      await waitFor(() => {
        expect(types(stored).at(-1)).toBe('reparentComponents');
      });
      await settle();
    },
  );
});

describe('a step made elsewhere that comes to nothing while a view asks behind another tab (#567)', () => {
  it('as it is refused: the one behind it shows on the scene without it, under what waits there', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const first = drawnAt(FIRST);
    for (const id of [FIRST, AFTER]) {
      await storedAndRead(stored, () => {
        drag(id, 8, 6);
      });
    }
    nest();
    const [last, nested] = [AFTER, THIRD].map(drawnAt);
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    const held = stored.holdReads();
    stored.refuse('setBounds');
    undo();
    undo();
    await statuses(stored, 200, 200, 409, 200);
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    expect([FIRST, AFTER, THIRD].map(drawnAt)).toEqual([first, last, nested]);
    held.open();
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200, 409, 200, 200);
    await settle();
    expect([FIRST, AFTER, THIRD].map(drawnAt)).toEqual([first, last, nested]);
  });

  it('as its edit changed nothing: what waits there stays, on the scene without the step', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const store = stored.holdStore('setBounds');
    stored.leaveUnchanged('setBounds');
    drag(FIRST, 8, 6);
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds']);
    });
    nest();
    const nested = drawnAt(THIRD);
    await showOther();
    reads.open();
    await found(LAYERED_NAME);
    undo();
    store.open();
    await statuses(stored, 200);
    await settle();
    expect(messages()).toHaveLength(1);
    expect(asking(LAYERED_NAME)).toBeDefined();
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    expect(drawnAt(THIRD)).toBe(nested);
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200);
    expect(types(stored)).toEqual(['setBounds', 'reparentComponents']);
    await settle();
  });
});

describe('what goes by the line while a view asks behind another tab (#567)', () => {
  it('its question closes when its edit is dropped as an Undo that it came back behind is refused', async () => {
    const dryRun = gate();
    const reads = gate();
    reads.open();
    const stored = await openBoth(reads);
    await storedAndRead(stored, () => {
      drag(FIRST, 8, 6);
    });
    const line = () =>
      canvas()?.querySelector(`[data-id="${SERVING}"] polyline`)?.getAttribute('points');
    const before = line();
    const sent = reconnects(dryRun);
    RECONNECT.ask();
    await showOther();
    dryRun.open();
    await found(LAYERED_NAME);
    stored.refuse('setBounds');
    const refusal = stored.holdStore('setBounds');
    undo();
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds', 'setBounds']);
    });
    // Back in the line, the reconnect comes after the Undo, whose result its view shows.
    await showLayered();
    await screen.findByRole('dialog', { name: RECONNECT.title });
    await settle();
    refusal.open();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: RECONNECT.title })).toBeNull();
    });
    await settle();
    expect(messages().join(' ')).toContain('The edit of this view after it was not done either.');
    expect(sent).toEqual(['setBounds']);
    expect(line()).toBe(before);
    // The view goes on, and says no more that it asks something.
    await showOther();
    await settle();
    expect(asking(LAYERED_NAME)).toBeUndefined();
  });

  it('a refusal in the view in front leaves that view editable, also with an Undo aside with the other one', async () => {
    const { stored } = await askBehind(undefined, undo);
    const refused = answerOther(true);
    dragOther();
    await waitFor(() => {
      expect(refused).toHaveLength(1);
    });
    await settle();
    const ofOther = answerOther();
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(1);
    });
    expect(messages().join(' ')).not.toContain('still waits for its turn');
    await showLayered();
    await answer(ARM.title, 'None');
    await statuses(stored, 200, 200);
    await settle();
  });

  it('Order in the view in front is made at once, on what it shows, also with an Undo and a drop aside', async () => {
    const reads = gate();
    const stored = await openBoth(reads);
    const ofOther = answerOther();
    await showOther();
    nestOther();
    drop('1202', OUTSIDE, document.querySelector<HTMLElement>('[data-view="4165"]') ?? undefined);
    undo();
    await showLayered();
    reads.open();
    await found(OTHER_NAME);
    await settle();
    const ofView = stored.holdReads();
    await bringToFront(FIRST);
    await waitFor(() => {
      expect(types(stored)).toEqual(['reorderComponents']);
    });
    ofView.open();
    await settle();
    await showOther();
    await answer(ARM.title, 'None');
    await waitFor(() => {
      expect(ofOther.map(({ type }) => type)).toEqual([
        'reparentComponents',
        'addComponents',
        'addComponents',
      ]);
    });
    await settle();
  });

  it('an Undo that comes back is one of which the reads show nothing yet, also after a rest meanwhile', async () => {
    const { stored } = await askBehind(undefined, undo);
    const ofOther = answerOther();
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(1);
    });
    await settle();
    expect(stored.sent).toEqual([]);
    await showLayered();
    await screen.findByRole('dialog', { name: ARM.title });
    const undone = stored.holdStore('reparentComponents');
    undone.open();
    const second = stored.holdStore('reparentComponents');
    await answer(ARM.title, 'None');
    await waitFor(() => {
      expect(stored.sent).toHaveLength(2);
    });
    // A connection goes by the relationships as that Undo leaves them: it reads them after its answer.
    let read = 0;
    server.use(
      http.get('*/api/models/:modelId/concepts/1337/relations', () => {
        read += stored.statuses.length;
        return HttpResponse.json({ items: [association] });
      }),
    );
    NEW_CONNECTION.ask();
    await settle();
    expect(screen.queryByRole('dialog', { name: NEW_CONNECTION.title })).toBeNull();
    second.open();
    await answer(NEW_CONNECTION.title, 'New');
    await statuses(stored, 200, 200, 200);
    expect(read).toBeGreaterThan(0);
    await settle();
  });
});

describe('the editing of a model while the edits of a view are aside (#567)', () => {
  const VIEW = 'view:a-view#1';
  const QUESTION = { viewId: 'a-view', view: 'A view' };
  const renamed = (name: string): Operation => ({
    type: 'rename',
    target: { kind: 'concept', id: '1337' },
    expected: 'v-1',
    name,
  });
  const text = { target: { kind: 'concept', id: '1337' }, field: 'name', text: 'Client' } as const;
  /** The editing of the open model, without a view, with how often it came to rest and what it sent. */
  const openEditing = async (refused: readonly string[] = []) => {
    const found: { editing?: EditingActions; rested: number } = { rested: 0 };
    const Probe = () => {
      found.editing = useEditingActions();
      found.rested = useEditingRest();
      return null;
    };
    const sent: string[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        const name = operation.type === 'rename' ? operation.name : operation.type;
        sent.push(name);
        return refused.includes(name)
          ? HttpResponse.json(conflictError, { status: 409 })
          : HttpResponse.json({
              dryRun: false,
              changed: true,
              valid: true,
              violations: [],
              versions: [],
              inverse: operation,
            } satisfies OperationResult);
      }),
    );
    renderWithProviders(
      <OpenModel modelId={fixtures.MODEL_ID}>
        <Probe />
      </OpenModel>,
    );
    await waitFor(() => {
      expect(found.editing).toBeDefined();
    });
    await settle();
    const { editing } = found;
    if (editing === undefined) {
      throw new Error('No editing');
    }
    return { editing, sent, rested: () => found.rested };
  };

  it('has the own texts in the order in which they are stored: those of what is aside come last', async () => {
    const { editing, sent } = await openEditing();
    const texts = () => editing.ownTexts.of(text, undefined);
    const asks = editing.ask(VIEW, { operation: renamed('X') });
    const undone = editing.undo();
    expect(texts()).toEqual(['X', 'Client']);
    const back = editing.asksUnseen(VIEW, QUESTION, [asks.edit]);
    // Not asked for yet: an editor begins with the text that is there.
    expect(texts()).toEqual([]);
    const elsewhere = editing.run('Rename', renamed('Y'));
    expect(texts()).toEqual(['Y']);
    back();
    // The Undo of the first one leaves the text that is there by then.
    expect(texts()).toEqual(['Y', 'X', 'Y']);
    const answered = editing.run('Rename', renamed('X'), {}, undefined, VIEW, undefined, asks);
    await act(() => Promise.all([elsewhere, answered, undone]));
    expect(sent).toEqual(['Y', 'X', 'X']);
    await settle();
  });

  it('comes to rest as what still works steps aside, so that a control shows the stored value again', async () => {
    const { editing, rested } = await openEditing(['refused']);
    await act(() => editing.run('Rename', renamed('refused')));
    await settle();
    const asks = editing.ask(VIEW);
    void editing.undo();
    expect(editing.atRest()).toBe(false);
    const before = rested();
    let back: () => void = () => undefined;
    act(() => {
      back = editing.asksUnseen(VIEW, QUESTION, [asks.edit]);
    });
    expect(editing.atRest()).toBe(true);
    expect(rested()).toBe(before + 1);
    act(() => {
      back();
      asks.end();
    });
    await settle();
  });

  it('has an Undo that comes back as one that the reads do not show, and counts what is aside for nobody', async () => {
    const { editing } = await openEditing();
    const differ = (asked?: AskedEdit) =>
      editing.childrenMayDiffer(Number.POSITIVE_INFINITY, asked);
    const earlier = editing.ask('view:another#2');
    const asks = editing.ask(VIEW, { adds: true });
    const undone = editing.undo();
    expect([editing.stepUnread(), differ(), differ(asks), differ(earlier)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    const back = editing.asksUnseen(VIEW, QUESTION, [asks.edit]);
    expect(differ()).toBe(false);
    // One of the view that is asked for and handed over meanwhile neither.
    const file = {
      type: 'importModel',
      file: btoa('ABC'),
      update: true,
      updateAll: false,
    } as const;
    const later = editing.run('Import', file, {}, undefined, VIEW);
    expect(differ()).toBe(false);
    earlier.end();
    await act(() => editing.run('Rename', renamed('elsewhere')));
    await settle();
    expect(editing.stepUnread()).toBe(false);
    back();
    expect([editing.stepUnread(), differ()]).toEqual([true, true]);
    act(() => {
      asks.end();
    });
    await act(() => Promise.all([undone, later]));
    await settle();
    expect([editing.stepUnread(), differ()]).toEqual([false, false]);
  });
});
