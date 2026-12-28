// @vitest-environment happy-dom

// Two questions of one view in the classic shell come one after the other, whatever each opens (#619):
// ARM's or the warning before a reconnect, asked by an edit in its turn, and Archi's New Connection question
// or the Magic Connector's menu, asked by a gesture that holds a place in the view's order. The menu would
// lie under a dialog that opened with it, and a press in the dialog would close it. Both are answered, or
// end without an answer, and what waits behind them is stored in the order in which the user made it. Two
// menus of the Magic Connector are in `views.test.tsx`, and the questions of the touch shell in
// `touchConnectDropped.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { useBrowserDialogs } from './browserDialogs.ts';
import { gate } from './gate.ts';
import {
  closeView,
  drag,
  figure,
  FIRST,
  host,
  nextTask,
  openView,
  SECOND,
  tellChange,
  THIRD,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, server } from './render.tsx';
import {
  ARM,
  CLIENT,
  holdClient,
  MAGIC,
  MAGIC_OF_SERVICES,
  NEW_CONNECTION,
  RECONNECT,
  reconnects,
  type Kind,
} from './viewQuestions.ts';

useLayeredView();
useBrowserDialogs();

const shown = ({ role, title }: Kind) => screen.queryByRole(role, { name: title });
const opens = ({ role, title }: Kind) => screen.findByRole(role, { name: title });
/** Waits as long as a question would need to open. */
const settle = async () => {
  await readsSettled();
  await act(nextTask);
};
/** Presses a button or an entry of a question as the pointer does: a press outside a menu closes it. */
const press = async (kind: Kind, [role, name]: Kind['answer'] = kind.answer) => {
  const pressed = within(await opens(kind)).getByRole(role, { name });
  fireEvent.pointerDown(pressed);
  fireEvent.pointerUp(pressed);
  fireEvent.click(pressed);
};
const escape = async (kind: Kind) => {
  fireEvent.keyDown(within(await opens(kind)).getAllByRole(kind.answer[0])[0] ?? document.body, {
    key: 'Escape',
  });
};

/**
 * Makes the gestures of two questions, `earlier` first, and a drag behind them, and lets the question
 * `first` come before the other one, which then waits for it.
 */
const askBoth = async (earlier: Kind, later: Kind, first: Kind) => {
  const [ofEarlier, ofLater] = [gate(), gate()];
  const [ofClient, ofOthers] = later.ofClient ? [ofLater, ofEarlier] : [ofEarlier, ofLater];
  const stored = await openView();
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async () => {
      await ofOthers.passed;
      return HttpResponse.json({ items: [] });
    }),
  );
  holdClient(ofClient);
  const sent = reconnects(ofOthers);
  earlier.ask();
  later.ask();
  // The tool of the palette is put down first.
  await act(nextTask);
  drag(FIRST, 8, 6);
  const [one, two] = first === earlier ? [ofEarlier, ofLater] : [ofLater, ofEarlier];
  one.open();
  await opens(first);
  two.open();
  await settle();
  const second = first === earlier ? later : earlier;
  expect(shown(first)).not.toBeNull();
  expect(shown(second)).toBeNull();
  expect(sent).toEqual([]);
  return { stored, sent, second };
};

/** The two that can be asked at once, and which of them comes first. */
const pairs = (
  [
    [ARM, MAGIC],
    [ARM, NEW_CONNECTION],
    // One drawn after a reconnect waits for that before it looks for the relationships that exist (#609).
    [RECONNECT, MAGIC],
    // The other way round, New Connection's question waits for the edit of the menu (#609).
    [NEW_CONNECTION, MAGIC_OF_SERVICES],
  ] as const
).flatMap(([earlier, later]) =>
  [earlier, later].map((first) => {
    const second = first === earlier ? later : earlier;
    return [first.name, second.name, earlier, later, first] as const;
  }),
);

describe('two questions of one view (#619)', () => {
  it.each(pairs)(
    '%s and then %s are both answered, and each edit is made',
    async (_first, _second, earlier, later, first) => {
      const { stored, sent, second } = await askBoth(earlier, later, first);
      await press(first);
      await opens(second);
      expect(shown(first)).toBeNull();
      await press(second);
      await waitFor(() => {
        expect(sent).toEqual([earlier.stores, later.stores, 'setBounds']);
      });
      await waitFor(() => {
        expect(stored.statuses.filter((status) => status !== 200)).toEqual([]);
      });
      expect(document.activeElement).toBe(host());
    },
  );

  it.each([
    ['Escape', () => escape(MAGIC)],
    [
      'a press outside it',
      () => {
        fireEvent.pointerDown(document.body);
      },
    ],
  ] as const)('the menu that ends by %s lets the one that waits come', async (_name, end) => {
    const { sent } = await askBoth(ARM, MAGIC, MAGIC);
    await end();
    await press(ARM);
    await waitFor(() => {
      expect(sent).toEqual(['compound', 'setBounds']);
    });
    expect(shown(MAGIC)).toBeNull();
  });

  it.each([
    ["ARM's question answered with None", ARM, () => press(ARM, ['button', 'None'])],
    ["ARM's question left by Escape", ARM, () => escape(ARM)],
    ['the warning answered with No', RECONNECT, () => press(RECONNECT, ['button', 'No'])],
  ] as const)('%s lets the menu that waits come', async (_name, kind, end) => {
    const { sent } = await askBoth(kind, MAGIC, kind);
    await end();
    await press(MAGIC);
    const without = kind === ARM ? ['reparentComponents'] : [];
    await waitFor(() => {
      expect(sent).toEqual([...without, 'compound', 'setBounds']);
    });
  });

  it('the one that waits is not asked when a refusal dropped it with the other', async () => {
    const reads = gate();
    const stored = await openView();
    const sent = reconnects(gate());
    const refusal = stored.holdStore('setBounds');
    stored.refuse('setBounds');
    drag(FIRST, 8, 6);
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', async () => {
        await reads.passed;
        return HttpResponse.json({ items: [] });
      }),
    );
    const ofClient = gate();
    holdClient(ofClient);
    ARM.ask();
    MAGIC.ask();
    ofClient.open();
    await opens(MAGIC);
    reads.open();
    await settle();
    // Every dialog that opens from here on, also one that closes again at once.
    const dialogs: (string | null)[] = [];
    const seen = new MutationObserver(() => {
      dialogs.push(
        ...[...document.querySelectorAll('dialog')].map((each) => each.getAttribute('aria-label')),
      );
    });
    seen.observe(document.body, { childList: true, subtree: true });
    refusal.open();
    await waitFor(() => {
      expect(shown(MAGIC)).toBeNull();
    });
    await settle();
    seen.disconnect();
    expect(dialogs).toEqual([]);
    expect(sent).toEqual(['setBounds']);
    expect(stored.statuses).toEqual([409]);
    // Nothing of the two holds the next edit back.
    drag(THIRD, 8, 6);
    await waitFor(() => {
      expect(stored.statuses).toEqual([409, 200]);
    });
  });

  it('both end with their view, and what waits behind them is stored', async () => {
    const { sent } = await askBoth(ARM, MAGIC, MAGIC);
    await closeView();
    await waitFor(() => {
      expect(sent).toEqual(['reparentComponents', 'setBounds']);
    });
    expect(shown(ARM)).toBeNull();
  });

  it('the one that waits comes also when what the other one is about is gone', async () => {
    const { stored, sent } = await askBoth(ARM, MAGIC, MAGIC);
    stored.byAnother.remove(CLIENT);
    act(() => {
      tellChange('delete');
    });
    await settle();
    await press(MAGIC);
    await press(ARM);
    // The connection is refused, and the drag behind it is dropped with it.
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 409]);
    });
    expect(sent).toEqual(['compound', 'compound']);
    expect(stored.containerOf(THIRD)).toBe(SECOND);
    await waitFor(() => {
      expect(figure(CLIENT)).toBeNull();
    });
  });

  it('an Undo asked for meanwhile waits for both answers', async () => {
    const { sent } = await askBoth(ARM, MAGIC, ARM);
    undo();
    await press(ARM);
    await opens(MAGIC);
    await settle();
    expect(sent).toEqual(['compound']);
    await press(MAGIC);
    // The Undo takes back what was asked for last, the drag.
    await waitFor(() => {
      expect(sent).toEqual(['compound', 'compound', 'setBounds', 'setBounds']);
    });
  });
});
