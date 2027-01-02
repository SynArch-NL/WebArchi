// @vitest-environment happy-dom

// A model that is closed and opened again while the edits made in it are under way or wait (#423). The
// editing that is open then did not ask for them, but it hears of each as the closed one is answered: what
// either shell shows, the folders that the model tree reads itself among it, is read once after the last
// answer and not while a gesture is under way, and a gesture on a view counts what came. It tells of
// nothing, and has nothing to undo. So it is for what was answered before the model was closed and not read
// yet. What nobody shows is only marked (`editing.test.tsx`).

import type { QueryClient } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { LastChange, Operation } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { Fragment, useState, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FRESH_FOR_MS, queryKeys, viewQuery } from '../src/api/queries.ts';
import {
  useEditingActions,
  viewGroup,
  type EditingActions,
} from '../src/editing/EditingContext.tsx';
import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { OpenModel } from '../src/model/OpenModel.tsx';
import { Browse } from '../src/touch/Browse.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, openGates, type Gate } from './gate.ts';
import {
  AFTER,
  answersStayFresh,
  bringToFront,
  closeView,
  drag,
  drawnAt,
  drawNote,
  editElsewhere,
  figure,
  FIRST,
  holdStaleReads,
  host,
  loads,
  openView,
  point,
  pointIn,
  SECOND,
  startOpening,
  storedAndRead,
  storedAt,
  storedUnread,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { OWNER, readsSettled, renderWithProviders, server } from './render.tsx';
import { LAYERED, SERVICES, type StoredView } from './storedView.ts';

useLayeredView();
// A test that failed leaves nothing held.
afterEach(openGates);

/** Has the model closed and opened again in one go, as by the library: all in it is new. */
function Again({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState(0);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpened((current) => current + 1);
        }}
      >
        Close and open
      </button>
      <Fragment key={opened}>{children}</Fragment>
    </>
  );
}
const closeAndOpen = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Close and open' }));
};
/** The stream that the open model has now says hello, with the last change, which the tab knows. */
const hello = (stream: string, lastChange: LastChange | null = null) => {
  FakeEventSource.opened.at(-1)?.emit('hello', { stream, lastChange });
};

describe('what a model that is opened again shows of an edit that is answered only then (#423)', () => {
  const MODEL = `/api/models/${fixtures.MODEL_ID}`;
  const CLIENT = '1337';
  const ACTORS = Object.values(fixtures.folders).find(({ items }) =>
    items.some(({ id }) => id === CLIENT),
  );
  const OTHER_VIEW = 'another-view';

  /** The name of Client as it is stored. */
  let stored = 'Client';
  /** The paths of the reads, from when a test empties it. */
  let reads: string[] = [];
  const onRequest = ({ request }: { request: Request }) => {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname.startsWith(MODEL) && !pathname.endsWith('/events')) {
      reads.push(pathname);
    }
  };
  beforeEach(() => {
    stored = 'Client';
    reads = [];
    server.events.on('request:start', onRequest);
    server.use(
      http.get(`*${MODEL}/tree/${ACTORS?.folder.id ?? ''}`, () =>
        HttpResponse.json({
          ...ACTORS,
          items: ACTORS?.items.map((item) =>
            item.id === CLIENT ? { ...item, name: stored, label: stored, text: stored } : item,
          ),
        }),
      ),
      http.get(`*${MODEL}/views/${OTHER_VIEW}`, () => HttpResponse.json(fixtures.views[LAYERED])),
    );
  });
  afterEach(() => {
    server.events.removeListener('request:start', onRequest);
    cleanup();
  });

  /** An edit that the app-api got: the stream that it named, and the gate before its answer. */
  interface Asked {
    readonly stream: string | null;
    readonly answer: Gate;
  }
  /** Holds the answer to each edit, which is stored just before it, and names them in turn. */
  function heldEdits(answered: () => Response = () => HttpResponse.json(recorded.renameResult)) {
    const asked: Asked[] = [];
    server.use(
      http.post(`*${MODEL}/operations`, async ({ request }) => {
        const answer = gate();
        asked.push({ stream: request.headers.get('x-webarchi-stream'), answer });
        const { operation } = (await request.json()) as { operation: Operation };
        await answer.passed;
        if (operation.type === 'rename') {
          stored = operation.name;
        }
        return answered();
      }),
    );
    /** Answers the edit of that number, once the app-api got it. */
    const answer = async (number: number) => {
      await waitFor(() => {
        expect(asked).toHaveLength(number);
      });
      asked[number - 1]?.answer.open();
    };
    return { asked, answer };
  }

  let editing: EditingActions;
  function Editing() {
    editing = useEditingActions();
    return (
      <>
        <UndoRedo />
        <Notices />
      </>
    );
  }
  const rename = (name: string) => {
    void editing.run('Rename', {
      type: 'rename',
      target: { kind: 'concept', id: CLIENT },
      name,
      expected: fixtures.concepts[CLIENT]?.version ?? '',
    });
  };
  const move = (viewId: string) => {
    void editing.run(
      'Move',
      {
        type: 'setBounds',
        changes: [
          {
            target: { kind: 'component', id: FIRST },
            expected: 'v1',
            bounds: { x: 0, y: 0, width: 10, height: 10 },
          },
        ],
      },
      undefined,
      undefined,
      viewGroup(viewId),
    );
  };

  /** Where each shell shows the objects of a folder, as its user opens one and sees a name. */
  interface Shell {
    readonly shown: ReactElement;
    readonly role: 'treeitem' | 'button';
    readonly open: (folder: HTMLElement) => void;
    /** The folders that it reads again, those that it shows. */
    readonly folders: readonly string[];
  }
  const nothing = () => undefined;
  const [BUSINESS, VIEWS] = ['Business', 'Views'].map(
    (name) => fixtures.tree.items.find(({ text }) => text === name)?.id ?? '',
  );
  const folderPath = (id = '') => `${MODEL}/tree/${id}`;
  const classic: Shell = {
    shown: <ModelTree />,
    role: 'treeitem',
    open: (folder) => {
      fireEvent.doubleClick(folder);
    },
    folders: [
      `${MODEL}/tree`,
      folderPath(ACTORS?.folder.id),
      folderPath(BUSINESS),
      folderPath(VIEWS),
    ],
  };
  const touch: Shell = {
    shown: (
      <Browse
        modelId={fixtures.MODEL_ID}
        canEdit
        onChoose={nothing}
        onNew={nothing}
        onMoveTo={nothing}
      />
    ),
    role: 'button',
    open: (folder) => {
      fireEvent.click(folder);
    },
    folders: [folderPath(ACTORS?.folder.id)],
  };
  const shells: readonly (readonly [string, Shell])[] = [
    ['the model tree', classic],
    ['the folders of the touch shell', touch],
  ];

  /** Opens the folders down to Client. */
  const openFolders = async ({ role, open: opens }: Shell) => {
    for (const name of ['Business', ACTORS?.folder.text ?? '']) {
      opens(await screen.findByRole(role, { name }));
    }
    await screen.findByRole(role, { name: 'Client' });
    await readsSettled();
  };
  /** The model in a shell, with its folders open down to Client and everything read, which stays fresh. */
  const openModel = async (shell: Shell, more: ReactNode = null): Promise<QueryClient> => {
    const { client } = renderWithProviders(
      <Again>
        <OpenModel modelId={fixtures.MODEL_ID}>
          <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
            <Editing />
            {shell.shown}
            {more}
          </WorkbenchProvider>
        </OpenModel>
      </Again>,
    );
    client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
    await openFolders(shell);
    hello('S1');
    return client;
  };
  /** Closes the model and opens it again, with the same folders, which are read already. */
  const openAgain = async (shell: Shell) => {
    closeAndOpen();
    hello('S2');
    reads = [];
    await openFolders(shell);
    expect(reads).toEqual([]);
  };
  const nameShown = (shell: Shell, name: string) => screen.queryByRole(shell.role, { name });
  /** Nothing tells of the edits of before, and none can be undone. */
  const showsNothingOfTheEdits = () => {
    expect(editing.current()).toMatchObject({ busy: false, undo: undefined, redo: undefined });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Undo|Redo) ./ })).toBeNull();
  };
  /** Waits until the closed editing has heard of an answer, which marks the folder of Client. */
  const marked = (client: QueryClient) =>
    waitFor(() => {
      expect(
        client.getQueryState(queryKeys.folder(fixtures.MODEL_ID, ACTORS?.folder.id ?? ''))
          ?.isInvalidated,
      ).toBe(true);
    });

  it.each(shells)(
    '%s reads once what the edits under way and waiting changed, after the last answer',
    async (_name, shell) => {
      const { asked, answer } = heldEdits();
      const client = await openModel(shell);
      rename('Client of before');
      rename('Client of after');
      await waitFor(() => {
        expect(asked).toHaveLength(1);
      });
      await openAgain(shell);
      await answer(1);
      await marked(client);
      // The second one is sent in the name of the stream of now, so the app-api does not tell of it.
      await waitFor(() => {
        expect(asked.map(({ stream }) => stream)).toEqual(['S1', 'S2']);
      });
      expect(reads).toEqual([]);
      expect(nameShown(shell, 'Client')).not.toBeNull();
      await answer(2);
      await screen.findByRole(shell.role, { name: 'Client of after' });
      await readsSettled();
      expect(reads.filter((path) => path.startsWith(`${MODEL}/tree`)).sort()).toEqual(
        [...shell.folders].sort(),
      );
      expect(new Set(reads).size).toBe(reads.length);
      showsNothingOfTheEdits();
    },
  );

  it.each(shells)('%s waits for a gesture that is under way then', async (_name, shell) => {
    const { asked, answer } = heldEdits();
    const client = await openModel(shell);
    rename('Client of before');
    await waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    await openAgain(shell);
    const release = editing.hold();
    await answer(1);
    await marked(client);
    await readsSettled();
    expect(reads).toEqual([]);
    release();
    await screen.findByRole(shell.role, { name: 'Client of before' });
    await readsSettled();
    expect(new Set(reads).size).toBe(reads.length);
  });

  it.each(shells)(
    '%s reads at once, and once, after an edit that is refused as someone else changed the model',
    async (_name, shell) => {
      const { asked, answer } = heldEdits(() =>
        HttpResponse.json(recorded.conflictError, { status: 409 }),
      );
      await openModel(shell);
      rename('Client of before');
      await waitFor(() => {
        expect(asked).toHaveLength(1);
      });
      await openAgain(shell);
      await answer(1);
      await screen.findByRole(shell.role, { name: 'Client of before' });
      await readsSettled();
      expect(reads.filter((path) => path.startsWith(`${MODEL}/tree`)).sort()).toEqual(
        [...shell.folders].sort(),
      );
      expect(new Set(reads).size).toBe(reads.length);
      showsNothingOfTheEdits();
    },
  );

  it('reads the view alone that a move was made in, and neither the tree nor another view', async () => {
    const { asked, answer } = heldEdits();
    function Views() {
      useQuery(viewQuery(fixtures.MODEL_ID, LAYERED));
      useQuery(viewQuery(fixtures.MODEL_ID, OTHER_VIEW));
      return null;
    }
    await openModel(classic, <Views />);
    move(LAYERED);
    await waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    await openAgain(classic);
    await answer(1);
    await waitFor(() => {
      expect(reads).toEqual([`${MODEL}/views/${LAYERED}`]);
    });
    await readsSettled();
    expect(reads).toEqual([`${MODEL}/views/${LAYERED}`]);
  });

  it('is told to the editing that is open last, when the model was closed and opened twice', async () => {
    const { asked, answer } = heldEdits();
    await openModel(classic);
    rename('Client of before');
    await waitFor(() => {
      expect(asked).toHaveLength(1);
    });
    await openAgain(classic);
    await openAgain(classic);
    await answer(1);
    await screen.findByRole('treeitem', { name: 'Client of before' });
    await readsSettled();
    expect(new Set(reads).size).toBe(reads.length);
  });
});

describe('a gesture on a view of a model that is opened again (#423)', () => {
  const layeredView = async () => {
    const stored = await openView((workbench) => <Again>{workbench}</Again>);
    answersStayFresh();
    return stored;
  };
  /** Opens the model again once the app-api got edits of these types, with the view as the user left it. */
  const openAgain = async (stored: StoredView, ...got: readonly Operation['type'][]) => {
    await waitFor(() => {
      expect(types(stored)).toEqual(got);
    });
    closeAndOpen();
    hello('S2');
    await waitFor(() => {
      expect(figure(FIRST)).not.toBeNull();
    });
    await readsSettled();
  };
  const answers = (stored: StoredView, ...statuses: readonly number[]) =>
    waitFor(() => {
      expect(stored.statuses).toEqual(statuses);
    });
  const moveAfter = () => {
    drag(AFTER, 24, 0);
  };
  const nestAfter = () => {
    drag(AFTER, 0, -180);
  };
  const isStale = (stored: StoredView, id: string) => drawnAt(id) !== storedAt(stored, id);
  const ends = [
    ['is answered', false],
    ['loses its answer', true],
  ] as const;
  const brings = [
    ['a new object', 'addComponents', drawNote],
    ['an object that was nested', 'reparentComponents', nestAfter],
  ] as const;

  it.each(
    ends.flatMap(([end, lost]) =>
      brings.map(([what, ...edit]) => [what, end, lost, ...edit] as const),
    ),
  )(
    'Order ▸ counts %s of an edit that %s, before the view is read',
    async (_what, _end, lost, type, make) => {
      const stored = await layeredView();
      const store = stored.holdStore(type);
      if (lost) {
        stored.loseAnswer(type);
      }
      make();
      await openAgain(stored, type);
      const onScreen = holdStaleReads(stored);
      store.open();
      await waitFor(() => {
        expect(onScreen.begun()).toBe(true);
      });
      const came = stored.childrenOf(SERVICES).at(-1) ?? '';
      expect([FIRST, SECOND, THIRD]).not.toContain(came);
      expect(isStale(stored, came)).toBe(true);
      await bringToFront(FIRST);
      onScreen.open();
      await answers(stored, lost ? 0 : 200, 200);
      expect(stored.childrenOf(SERVICES)).toEqual([SECOND, THIRD, came, FIRST]);
    },
  );

  // The services that the two objects show, and a relationship between them.
  const [PARENT, CHILD] = ['1202', '1214'];
  const component = (id: string) => ({ kind: 'component' as const, id });
  const connection: Operation = {
    type: 'addComponents',
    components: [
      {
        container: component(SECOND),
        object: {
          eClass: 'DiagramModelArchimateConnection',
          id: 'of-before',
          source: SECOND,
          target: THIRD,
          archimateRelationship: 'r1',
        },
      },
    ],
  };
  const turn: Operation = {
    type: 'invertRelationships',
    targets: [{ target: { kind: 'concept', id: 'r1' }, expected: '' }],
  };
  it.each([
    ['drew', connection, false],
    ['turned', turn, true],
  ] as const)(
    'a nesting adds no connection beside the one that an edit of the closed model %s',
    async (_what, edit, shown) => {
      const stored = await layeredView();
      stored.relate('r1', PARENT, CHILD, 'CompositionRelationship');
      if (shown) {
        stored.byAnother.connect('of-before', SECOND, THIRD, 'r1');
        tellChange('addComponents');
        await waitFor(() => {
          expect(figure('of-before')).not.toBeNull();
        });
        await readsSettled();
      }
      const store = stored.holdStore(edit.type);
      editElsewhere(edit);
      await openAgain(stored, edit.type);
      const onScreen = holdStaleReads(stored);
      store.open();
      await waitFor(() => {
        expect(onScreen.begun()).toBe(true);
      });
      const [from, to] = [pointIn(THIRD), pointIn(SECOND)];
      drag(THIRD, to.clientX - from.clientX, to.clientY - from.clientY);
      onScreen.open();
      if (shown) {
        // Only the child relates to the parent now, so a new relationship is offered.
        const question = await screen.findByRole('dialog', { name: 'New Relationship' });
        fireEvent.click(within(question).getByRole('button', { name: 'None' }));
      }
      await answers(stored, 200, 200);
      expect(stored.containerOf(THIRD)).toBe(SECOND);
      expect(stored.sent.at(-1)?.type).toBe('reparentComponents');
    },
  );

  it('a nesting adds the connection of a relationship again that an edit of the closed model deleted', async () => {
    const stored = await layeredView();
    stored.relate('r1', PARENT, CHILD, 'CompositionRelationship');
    stored.byAnother.connect('of-before', SECOND, THIRD, 'r1');
    tellChange('addComponents');
    await waitFor(() => {
      expect(figure('of-before')).not.toBeNull();
    });
    await readsSettled();
    const store = stored.holdStore('delete');
    // By a press on the middle of its line, and the key.
    const line = figure('of-before')?.querySelector('polyline')?.getAttribute('points') ?? '';
    const [x = 0, y = 0, toX = 0, toY = 0] = line.split(/[ ,]/).map(Number);
    for (const type of ['pointerdown', 'pointerup']) {
      point(type, { clientX: (x + toX) / 2, clientY: (y + toY) / 2 });
    }
    fireEvent.keyDown(host(), { key: 'Delete', code: 'Delete' });
    await openAgain(stored, 'delete');
    const onScreen = holdStaleReads(stored);
    store.open();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    expect(figure('of-before')).not.toBeNull();
    const [from, to] = [pointIn(THIRD), pointIn(SECOND)];
    drag(THIRD, to.clientX - from.clientX, to.clientY - from.clientY);
    onScreen.open();
    await answers(stored, 200, 200);
    expect(stored.containerOf(THIRD)).toBe(SECOND);
    expect(stored.sent.at(-1)).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'reparentComponents' },
        { type: 'addComponents', components: [{ object: { archimateRelationship: 'r1' } }] },
      ],
    });
  });

  it('Order ▸ counts an Undo that is answered once the model is opened again', async () => {
    const stored = await layeredView();
    await storedAndRead(stored, drawNote);
    const store = stored.holdStore('delete');
    undo();
    await openAgain(stored, 'addComponents', 'delete');
    const onScreen = holdStaleReads(stored);
    store.open();
    await waitFor(() => {
      expect(onScreen.begun()).toBe(true);
    });
    await bringToFront(FIRST);
    onScreen.open();
    await answers(stored, 200, 200, 200);
    expect(stored.childrenOf(SERVICES)).toEqual([SECOND, THIRD, FIRST]);
  });

  it.each(ends)(
    'waits in a view that opens once an edit %s, until the view has read what that left',
    async (_end, lost) => {
      const stored = await layeredView();
      const store = stored.holdStore('setBounds');
      if (lost) {
        stored.loseAnswer('setBounds');
      }
      moveAfter();
      await openAgain(stored, 'setBounds');
      const before = drawnAt(AFTER);
      await closeView();
      store.open();
      await answers(stored, lost ? 0 : 200);
      const read = stored.holdReads();
      await startOpening();
      await waitFor(() => {
        expect(loads()).toBe(true);
      });
      read.open();
      await waitFor(() => {
        expect(drawnAt(AFTER)).toBe(storedAt(stored, AFTER));
      });
      expect(storedAt(stored, AFTER)).not.toBe(before);
    },
  );

  it('waits so in a view that opens between two answers, and then takes a gesture on what it shows', async () => {
    const stored = await layeredView();
    const [move, later] = [stored.holdStore('setBounds'), stored.holdStore('rename')];
    moveAfter();
    editElsewhere({
      type: 'rename',
      target: { kind: 'concept', id: PARENT },
      name: 'Another name',
      expected: '',
    });
    await openAgain(stored, 'setBounds');
    await closeView();
    move.open();
    // The closed editing sends the second once it has heard the first answer.
    await waitFor(() => {
      expect(types(stored)).toEqual(['setBounds', 'rename']);
    });
    const read = stored.holdReads();
    await startOpening();
    await waitFor(() => {
      expect(loads()).toBe(true);
    });
    read.open();
    await waitFor(() => {
      expect(drawnAt(AFTER)).toBe(storedAt(stored, AFTER));
    });
    moveAfter();
    await answers(stored, 200, 200);
    later.open();
    await answers(stored, 200, 200, 200);
    expect(screen.queryByText(/was not done/)).toBeNull();
  });

  /** Has the reads of the model hold the last change, as the app-api's do. */
  const modelHolds = (lastChange: LastChange) => {
    server.use(
      http.get('*/api/models/:modelId', () => HttpResponse.json({ ...fixtures.model, lastChange })),
    );
  };
  const changeOf = (by: string): LastChange => ({
    by,
    at: '2026-01-01T00:00:01.000Z',
    operation: 'addComponents',
  });

  it('waits until the view has read an edit that was answered, and not read, before the model closed', async () => {
    const stored = await layeredView();
    const own = changeOf('https://example.org/actor/own');
    modelHolds(own);
    const reads = await storedUnread(stored, drawNote);
    const note = stored.childrenOf(SERVICES).at(-1) ?? '';
    closeAndOpen();
    hello('S2', own);
    await waitFor(() => {
      expect(loads()).toBe(true);
    });
    reads.open();
    await waitFor(() => {
      expect(figure(note)).not.toBeNull();
    });
    await bringToFront(FIRST);
    await answers(stored, 200, 200);
    expect(stored.childrenOf(SERVICES)).toEqual([SECOND, THIRD, note, FIRST]);
  });

  it("Order ▸ counts an object of another tab's change that the model was closed before it read", async () => {
    const stored = await layeredView();
    const theirs = changeOf('someone');
    modelHolds(theirs);
    const reads = holdStaleReads(stored);
    stored.byAnother.addNote('theirs', SERVICES);
    FakeEventSource.opened.at(-1)?.emit('change', {
      lastChange: theirs,
      operations: ['addComponents'],
    });
    await waitFor(() => {
      expect(reads.begun()).toBe(true);
    });
    closeAndOpen();
    hello('S2', theirs);
    await waitFor(() => {
      expect(figure(FIRST)).not.toBeNull();
    });
    expect(figure('theirs')).toBeNull();
    await bringToFront(FIRST);
    reads.open();
    await answers(stored, 200);
    expect(stored.childrenOf(SERVICES)).toEqual([SECOND, THIRD, 'theirs', FIRST]);
  });
});
