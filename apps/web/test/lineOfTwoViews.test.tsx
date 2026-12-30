// @vitest-environment happy-dom

// The one line of the edits of a model never stops (#567): whatever is asked for in two views, all of it is
// over once what it reads is answered and the user has answered what it asks. Each sequence here is a
// random one of what a user does there: drags, gestures that read or ask before their edit is known,
// Undos, Redos, and another tab, while the reads are answered or refused late, some edits are refused or
// lose their answer, and a question waits behind the other tab. A step that waits for what waits for it is
// found so in whatever shape it comes. At the end the Layered View shows what is stored. The cases that are
// known by name are in `asideEdits.test.tsx`, and the line without a view is in
// `packages/editing/test/line.test.ts`, with a random test of its own.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it, onTestFinished } from 'vitest';

import { setPainterSource } from '../src/views/formatPainter.ts';
import { useBrowserDialogs } from './browserDialogs.ts';
import { gate, type Gate } from './gate.ts';
import {
  allSettled,
  drag,
  drawnAt,
  drop,
  figure,
  FIRST,
  nextTask,
  OUTSIDE,
  redo,
  SECOND,
  THIRD,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { server } from './render.tsx';
import {
  answerOther,
  asking,
  clickOther,
  dragOther,
  LAYERED_NAME,
  nestOther,
  openBoth,
  OTHER_NAME,
  settle,
  showLayered,
  showOther,
} from './secondView.ts';
import type { StoredView } from './storedView.ts';
import {
  ARCHISURANCE,
  association,
  CLIENT,
  MAGIC,
  nest,
  NEW_CONNECTION,
  type Kind,
  useTool,
} from './viewQuestions.ts';

useLayeredView();
useBrowserDialogs();

/** Random numbers from 0 to `below` that a seed gives again (mulberry32). */
const randomFrom = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
};
/** Holds each read of relationships by itself, until it is answered or refused, or all are. */
const holdEach = () => {
  const held: { readonly gate: Gate; refused: boolean }[] = [];
  let isHolding = true;
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', async ({ params }) => {
      const read = { gate: gate(), refused: false };
      if (isHolding) {
        held.push(read);
        await read.gate.passed;
      }
      return read.refused
        ? new HttpResponse(null, { status: 503 })
        : HttpResponse.json({ items: params.conceptId === '1337' ? [association] : [] });
    }),
  );
  /** Lets one go, whichever: a read that began later may be answered earlier. */
  const letGo = (random: (below: number) => number, refused: boolean) => {
    const [read] = held.splice(random(held.length), 1);
    if (read !== undefined) {
      read.refused = refused;
      read.gate.open();
    }
  };
  return {
    letGo,
    letAllGo: () => {
      isHolding = false;
      held.splice(0).forEach((read) => {
        read.gate.open();
      });
    },
  };
};
/** The question in front: a dialog, which keeps the user from all else, or the Magic Connector's menu. */
const question = () =>
  screen.queryByRole('dialog') ?? screen.queryByRole('menu', { name: MAGIC.title });
/** Gives one of its answers. */
const answerWith = (random: (below: number) => number) => {
  const asked = question();
  if (asked !== null) {
    const answers = within(asked).queryAllByRole(
      asked.getAttribute('role') === 'menu' ? 'menuitem' : 'button',
      { name: /^(OK|None|New|Cancel|Yes|No|Serves)/ },
    );
    fireEvent.click(answers[random(answers.length)] ?? document.body);
  }
};
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const asks = (kind: Kind) => () => {
  if (figure(CLIENT) !== null && figure(ARCHISURANCE) !== null) {
    kind.ask();
  }
};
const dragged = (id: string) => () => {
  if (figure(id) !== null) {
    drag(id, 8, 6);
  }
};
/** Whether nothing waits any more: what was asked for is over, and neither view asks a question. */
const allIsOver = async () => {
  const line = { isOver: false };
  void allSettled().then(() => {
    line.isOver = true;
  });
  await settle();
  const isAsked = [LAYERED_NAME, OTHER_NAME].some((view) => asking(view) !== undefined);
  return line.isOver && question() === null && !isAsked;
};
/** Where the Layered View draws the services, and where they are stored. */
const shownPlaces = () => [FIRST, SECOND, THIRD].map(drawnAt);
const storedPlaces = (stored: StoredView) =>
  [FIRST, SECOND, THIRD].map((id) => {
    const { x, y } = stored.placeOf(id);
    return `translate(${String(x)} ${String(y)})`;
  });

it.each(Array.from({ length: 24 }, (_, seed) => seed))(
  'all that two views ask for is over in the end, whatever they ask: sequence %i (#567)',
  async (seed) => {
    const random = randomFrom(seed);
    const opened = gate();
    opened.open();
    const stored = await openBoth(opened);
    const ofOther = answerOther();
    onTestFinished(() => {
      setPainterSource(undefined);
    });
    await showOther();
    useTool('Format Painter (empty)');
    clickOther(80);
    await screen.findByRole('button', { name: 'Format Painter (primed)' });
    useTool('Select');
    await showLayered();
    const { letGo, letAllGo } = holdEach();
    const front: { view: 'layered' | 'other' } = { view: 'layered' };
    const log: string[] = [];
    const show = async (view: typeof front.view) => {
      front.view = view;
      await (view === 'layered' ? showLayered() : showOther());
    };
    const turn = () => show(front.view === 'layered' ? 'other' : 'layered');
    const gestures = {
      layered: {
        drag: dragged(FIRST),
        dragThird: dragged(THIRD),
        drop: () => {
          drop('1202', OUTSIDE);
        },
        nest: () => {
          if (figure(SECOND) !== null && figure(THIRD) !== null) {
            nest();
          }
        },
        connect: asks(NEW_CONNECTION),
        magic: asks(MAGIC),
      },
      other: {
        drag: dragOther,
        nest: nestOther,
        // An edit of a view that is not refused while an Undo waits.
        paint: () => {
          useTool('Format Painter (primed)');
          clickOther(340);
          useTool('Select');
        },
      },
    };
    const anywhere = {
      undo,
      redo,
      turn,
      answered: () => {
        letGo(random, false);
      },
      refused: () => {
        letGo(random, true);
      },
      refuse: () => {
        stored.refuse('setBounds');
      },
      lose: () => {
        stored.loseAnswer('setBounds');
      },
      wait: pause,
    };
    const often = Object.entries({ undo, turn });
    for (let made = 0; made < 24; made += 1) {
      if (screen.queryByRole('dialog') !== null) {
        log.push('answer');
        answerWith(random);
      } else {
        // The gestures of the view in front come up more often than there are of them.
        const own = Object.entries(gestures[front.view]);
        const all = [...own, ...own, ...often, ...often, ...Object.entries(anywhere)];
        const [name, make] = all[random(all.length)] ?? ['wait', pause];
        log.push(name);
        await make();
      }
      await act(nextTask);
    }

    // The user answers all that is asked, in the one view and in the other.
    letAllGo();
    let isOver = false;
    for (let round = 0; round < 40 && !isOver; round += 1) {
      answerWith(random);
      isOver = await allIsOver();
      await turn();
    }
    expect({ isOver, log }).toEqual({ isOver: true, log });
    // The Layered View shows what is stored, and the next edit goes out.
    await show('layered');
    await settle();
    expect({ log, drawn: shownPlaces() }).toEqual({ log, drawn: storedPlaces(stored) });
    await show('other');
    const before = ofOther.length;
    dragOther();
    await waitFor(() => {
      expect(ofOther).toHaveLength(before + 1);
    });
    await settle();
  },
  20_000,
);
