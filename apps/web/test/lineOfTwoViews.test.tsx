// @vitest-environment happy-dom

// The one line of the edits of a model never stops (#567): whatever is asked for in two views, all of it is
// over once what it reads is answered and the user has answered what it asks. Each sequence here is a
// random one of what a user does there: drags, gestures that read or ask before their edit is known,
// Undos, Redos, and another tab, while the reads are answered or refused late, some edits are refused or
// lose their answer, and a question waits behind the other tab. A step that waits for what waits for it is
// found so in whatever shape it comes. At the end the Layered View shows what is stored.
//
// The second kind of sequence holds the reads for the screen, which would correct it: what a view draws is what
// is stored also before them. In each round the view asks behind the other tab, with edits before the one that
// asks and behind it, of the same few objects in and out of their group, and Undos and Redos are made
// meanwhile.
//
// The cases that are known by name are in `asideEdits.test.tsx`, and the line without a view is in
// `packages/editing/test/line.test.ts`, with a random test of its own.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it, onTestFinished, vi } from 'vitest';

import type * as QueriesModule from '../src/api/queries.ts';
import { setPainterSource } from '../src/views/formatPainter.ts';
import { useBrowserDialogs } from './browserDialogs.ts';
import { gate, type Gate } from './gate.ts';
import {
  allSettled,
  click,
  drag,
  drawnAt,
  drop,
  figure,
  FIRST,
  host,
  nextTask,
  OUTSIDE,
  pointIn,
  redo,
  SECOND,
  storedAt,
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
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';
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

/** How many reads of a view the gestures make themselves at the moment, apart from those for the screen. */
const byGestures = vi.hoisted(() => ({ reads: 0 }));
vi.mock('../src/api/queries.ts', async (load) => {
  const actual = await load<typeof QueriesModule>();
  return {
    ...actual,
    // Only the edits call it from outside its module.
    readView: async (...args: Parameters<typeof actual.readView>) => {
      byGestures.reads += 1;
      try {
        return await actual.readView(...args);
      } finally {
        byGestures.reads -= 1;
      }
    },
  };
});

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
const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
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
const allIsOver = async (rest = settle) => {
  const line = { isOver: false };
  void allSettled().then(() => {
    line.isOver = true;
  });
  await rest();
  const isAsked = [LAYERED_NAME, OTHER_NAME].some((view) => asking(view) !== undefined);
  return line.isOver && question() === null && !isAsked;
};
/** That the Layered View draws the group of the services and what it holds where they are stored. */
const expectAsStored = (
  stored: StoredView,
  log: readonly string[],
  added: Iterable<string> = [],
) => {
  const ids = [SERVICES, FIRST, SECOND, THIRD, ...added];
  const places = ids.map((id) =>
    stored.containerOf(id) === undefined ? undefined : storedAt(stored, id),
  );
  expect({ log, drawn: ids.map(drawnAt) }).toEqual({ log, drawn: places });
};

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
    expectAsStored(stored, log);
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

it.each(Array.from({ length: 24 }, (_, seed) => seed))(
  'a view draws what is stored, before any read, after an Undo made elsewhere while it asks: sequence %i (#567)',
  async (seed) => {
    const random = randomFrom(seed);
    const opened = gate();
    opened.open();
    const stored = await openBoth(opened);
    const log: string[] = [];
    const given = new Set([...stored.childrenOf(LAYERED), FIRST, SECOND, THIRD]);
    /** What was added to the view, also when it is there no more. */
    const added = new Set<string>();
    const drawnOfAdded = () => {
      for (const id of stored.childrenOf(LAYERED)) {
        if (!given.has(id)) {
          added.add(id);
        }
      }
      return [...added].filter((id) => figure(id) !== null);
    };
    /** Drags an object out of its container, and one that is out into the group. */
    const draggedOver = (id: string) => () => {
      if (figure(id) !== null && figure(SERVICES) !== null) {
        const from = pointIn(id);
        const to = from.clientX < 0 ? pointIn(SERVICES) : OUTSIDE;
        drag(id, to.clientX - from.clientX, to.clientY - from.clientY);
      }
    };
    const often = {
      drag: dragged(FIRST),
      dragOver: draggedOver(FIRST),
      dragThird: dragged(THIRD),
      dragThirdOver: draggedOver(THIRD),
    };
    const edits = {
      ...often,
      dragSecond: dragged(SECOND),
      dragGroup: dragged(SERVICES),
      dragAdded: () => {
        dragged(drawnOfAdded().at(-1) ?? FIRST)();
      },
      drop: () => {
        drop('1202', OUTSIDE);
      },
      deleteGroup: () => {
        if (figure(SERVICES) !== null) {
          click(SERVICES);
          fireEvent.keyDown(host(), { key: 'Delete' });
        }
      },
    };
    const steps = {
      undo,
      redo,
      refused: () => {
        const types = ['setBounds', 'reparentComponents', 'delete', 'restore'] as const;
        stored.refuse(types[random(types.length)] ?? 'setBounds');
      },
    };
    const make = async (
      count: number,
      of: readonly Readonly<Record<string, () => void>>[],
      rest: () => Promise<void>,
    ) => {
      const all = of.flatMap((each) => Object.entries(each));
      for (let made = 0; made < count; made += 1) {
        const [name, one] = all[random(all.length)] ?? ['wait', () => undefined];
        log.push(name);
        one();
        await rest();
      }
    };
    const tick = () => act(nextTask);
    const untilOver = async () => {
      let isOver = false;
      for (let waited = 0; waited < 40 && !isOver; waited += 1) {
        answerWith(random);
        isOver = await allIsOver(pause);
      }
      expect({ isOver, log }).toEqual({ isOver: true, log });
    };

    for (let round = 0; round < 3; round += 1) {
      await make(1 + random(2), [edits, often], settle);
      // From here on nothing corrects what the edits and the steps leave on the screen.
      let isHeld = true;
      const reads = stored.holdReadsWhile(() => isHeld && byGestures.reads === 0);
      const { letAllGo } = holdEach();
      const services = [figure(SECOND), figure(THIRD)];
      const mayNest = !services.includes(null) && stored.containerOf(THIRD) !== SECOND;
      log.push(mayNest ? 'nest' : 'connect');
      (mayNest ? nest : asks(NEW_CONNECTION))();
      await make(random(3), [edits, often], tick);
      log.push('turn');
      await showOther();
      letAllGo();
      await pause();
      await make(1 + random(2), [steps, { undo }, { undo }], random(2) === 0 ? pause : tick);
      log.push('turn');
      await showLayered();
      await untilOver();
      // The user goes on, on what the screen shows.
      await make(random(3), [often, steps, { undo }], tick);
      await untilOver();
      expectAsStored(stored, log, drawnOfAdded());
      isHeld = false;
      reads.open();
      await settle();
      expectAsStored(stored, log, drawnOfAdded());
    }
  },
  20_000,
);
