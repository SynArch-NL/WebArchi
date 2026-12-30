// @vitest-environment happy-dom

// A rename in the model tree of an object whose row still shows an earlier name (#677): when someone else
// gave it the name that is stored, the rename is a conflict, and when the user did, whichever way, it is
// not. The tree is held here for as long as the row has to show the earlier name, also once everything
// else is read again after the user's own change.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import type { Operation, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openCsvImport } from '../src/exchange/exchangeDialogs.ts';
import { closeFindReplace } from '../src/model/findReplace.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, openGates } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { notices } from './notices.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { endUnderWay } from './underWay.ts';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
/** The concept Client, and its figure in the Layered View. */
const CLIENT = '1337';
const FIGURE = '4071';
const TARGET = { kind: 'concept', id: CLIENT } as const;
const layered = fixtures.views[LAYERED];
const client = fixtures.concepts[CLIENT];
const found = Object.values(fixtures.folders).find(({ items }) =>
  items.some(({ id }) => id === CLIENT),
);
if (layered === undefined || client === undefined || found === undefined) {
  throw new Error('The fixtures lack the Layered View or Client');
}
/** The notice of a rename that meets what someone else changed. */
const CONFLICT =
  'Rename was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again.';

useLayoutHeight(4000);
useFixtureServer();

/** What the app-api stores of Client, whose version follows from it, and of the model. */
let stored: { name: string; documentation: string };
let modelName: string;
const version = () => `v-${stored.name}-${stored.documentation}`;
/** The names that the renames sent give, with those that the app-api refused. */
let sent: string[];
/** The reads of the tree wait for this. */
let tree: Promise<void>;
/** The answer of the next edit is lost, which is stored all the same. */
let losesAnswer: boolean;
/** The edits wait for this before they are made. */
let edits: Promise<void>;
/** How many times the version and the name of an object were read. */
let versionReads: number;
let reads: QueryClient;
let close: () => void;

/** Makes an operation of Client's or the model's name, and answers what the app-api does. */
function make(operation: Operation): Response {
  const [first] = operation.type === 'compound' ? operation.operations : [operation];
  if (first === undefined) {
    throw new Error('An edit of nothing');
  }
  const before = { name: stored.name, version: version() };
  const answer = (target: OperationResult['versions'][number], inverse: Operation) => {
    const { lastChange, ...result } = recorded.renameResult;
    return HttpResponse.json({ ...result, lastChange, versions: [target], inverse });
  };
  if (first.type === 'importCsv' || first.type === 'replaceModel') {
    // The import gives the name that its file holds, and its inverse that of the model that it carries.
    stored.name = first.type === 'importCsv' ? (first.elements ?? '') : String(first.model.name);
    return answer(
      { target: TARGET, version: version(), previous: before.version },
      {
        type: 'replaceModel',
        expected: 'content',
        model: { eClass: 'ArchimateModel', name: before.name },
        images: { add: [], remove: [] },
      },
    );
  }
  if (first.type !== 'rename') {
    throw new Error(`No ${first.type} here`);
  }
  sent.push(first.name);
  const { target } = first;
  if (target.kind === 'model') {
    const inverse = { ...first, name: modelName, expected: `v-${first.name}` };
    modelName = first.name;
    return answer({ target, version: `v-${modelName}` }, inverse);
  }
  if (first.expected !== before.version) {
    return HttpResponse.json(recorded.conflictError, { status: 409 });
  }
  stored.name = first.name;
  return answer(
    { target, version: version() },
    { ...first, name: before.name, expected: version() },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  stored = { name: client.name, documentation: 'as it was' };
  modelName = fixtures.model.name;
  sent = [];
  tree = Promise.resolve();
  losesAnswer = false;
  edits = Promise.resolve();
  versionReads = 0;
  const named = <T extends { readonly id: string }>(each: T) =>
    each.id === CLIENT
      ? { ...each, name: stored.name, label: stored.name, text: stored.name }
      : each;
  const model = () => ({ ...fixtures.model, name: modelName, version: `v-${modelName}` });
  server.use(
    http.get(`*/api/models/${MODEL}`, () => HttpResponse.json(model())),
    http.get(`*/api/models/${MODEL}/tree/${found.folder.id}`, async () => {
      await tree;
      return HttpResponse.json({ ...found, items: found.items.map(named) });
    }),
    http.get(`*/api/models/${MODEL}/search`, async () => {
      await tree;
      const match = { ...found.items.find(({ id }) => id === CLIENT), path: [] };
      const matches = [named({ ...match, id: CLIENT })];
      return HttpResponse.json({ matches, folders: [], total: 1 });
    }),
    http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () =>
      HttpResponse.json({ ...layered, concepts: layered.concepts.map(named) }),
    ),
    http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, () =>
      HttpResponse.json({ ...client, name: stored.name, version: version() }),
    ),
    http.get(`*/api/models/${MODEL}/versions`, () => {
      versionReads += 1;
      return HttpResponse.json({
        items: [{ target: TARGET, version: version(), name: stored.name }],
        missing: [],
      });
    }),
    http.post(`*/api/models/${MODEL}/operations`, async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      await edits;
      const answer = make(operation);
      if (losesAnswer) {
        losesAnswer = false;
        return HttpResponse.error();
      }
      return answer;
    }),
  );
});
afterEach(async () => {
  openGates();
  await readsSettled();
  await endUnderWay();
  closeFindReplace();
  vi.unstubAllGlobals();
});

/** The row with a name, but not one of the tree that a search hides. */
const rowOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(`[role="treeitem"][title="${name}"]`)].find(
    (each) => each.closest('[hidden]') === null,
  );
async function row(name: string): Promise<HTMLElement> {
  return waitFor(() => {
    const there = rowOf(name);
    if (there === undefined) {
      throw new Error(`No row ${name}`);
    }
    return there;
  });
}

/** The workbench with the Layered View and the row of Client. */
async function open() {
  const rendered = renderWithProviders(<Workbench modelId={MODEL} viewId={LAYERED} />);
  reads = rendered.client;
  close = rendered.unmount;
  fireEvent.doubleClick(await row('Business'));
  fireEvent.doubleClick(await row('Actors'));
  fireEvent.click(await row('Client'));
  await waitFor(() => {
    expect(document.querySelector(`[data-view] [data-id="${FIGURE}"]`)).not.toBeNull();
  });
  await readsSettled();
}
/** Holds the reads of the tree from now on, so that its rows stay as they are. */
function holdTree() {
  tree = gate().passed;
}

const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
/** All that is read again is, but the tree, and the editing knows it. */
async function othersRead() {
  const others = () =>
    reads.isFetching({
      predicate: ({ queryKey }) => queryKey[2] !== 'tree' && queryKey[2] !== 'search',
    });
  await act(async () => {
    for (let quiet = 0; quiet < 5; quiet = others() > 0 ? 0 : quiet + 1) {
      await nextTask();
    }
  });
}

/** Renames the object of a row, which shows its name still. */
async function rename(from: string, to: string) {
  const item = await row(from);
  fireEvent.click(item);
  fireEvent.keyDown(item, { key: 'F2', code: 'F2' });
  fireEvent.keyUp(item, { key: 'F2', code: 'F2' });
  const field = within(item).getByRole('textbox', { name: 'New name' });
  fireEvent.change(field, { target: { value: to } });
  fireEvent.keyDown(field, { key: 'Enter' });
}
/** Someone else changes the object, and nothing tells the user yet. */
const byAnother = (change: Partial<typeof stored>) => {
  stored = { ...stored, ...change };
};
/** The page hears of the change, and the rows show the new name. */
async function shows(name: string) {
  act(() => {
    FakeEventSource.opened.at(-1)?.emit('change', {
      lastChange: recorded.renameResult.lastChange,
      operations: ['rename'],
    });
  });
  await row(name);
  await readsSettled();
}
const nowNamed = async (name: string) => {
  await waitFor(() => {
    expect(stored.name).toBe(name);
  });
};

/** Import CSV with a file that gives Client the name Buyer. */
function importFile() {
  act(() => {
    openCsvImport(MODEL, 'Archisurance');
  });
  const dialog = screen.getByRole('dialog', { name: 'Import CSV' });
  fireEvent.change(dialog.querySelector('input[type="file"]') ?? dialog, {
    target: { files: [new File(['Buyer'], 'elements.csv')] },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
}

/** The user's own ways to give Client the name Buyer. */
const OWN_WAYS: Record<string, () => Promise<void> | void> = {
  'in the tree': () => rename('Client', 'Buyer'),
  'in a view': async () => {
    const view = document.querySelector(`[data-view="${LAYERED}"]`) ?? document.body;
    const figure = view.querySelector(`[data-id="${FIGURE}"]`);
    // The view is not zoomed here.
    const [, x, y] = /translate\((\d+) (\d+)\)/.exec(figure?.getAttribute('transform') ?? '') ?? [];
    for (const type of ['pointerdown', 'pointerup']) {
      act(() => {
        figure?.closest('svg')?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 1,
            clientX: Number(x) + 20,
            clientY: Number(y) + 8,
          }),
        );
      });
    }
    await othersRead();
    fireEvent.keyDown(view, { key: 'F2' });
    const label = await screen.findByRole('textbox', { name: 'Label' });
    fireEvent.input(label, { target: { value: 'Buyer' } });
    fireEvent.keyDown(label, { key: 'Enter' });
  },
  'in the Properties': async () => {
    const field = await screen.findByRole('textbox', { name: 'Name:' });
    fireEvent.change(field, { target: { value: 'Buyer' } });
    fireEvent.keyDown(field, { key: 'Enter' });
  },
  'by a replace': async () => {
    fireEvent.keyDown(await row('Client'), { key: 'f', code: 'KeyF', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Find/Replace' });
    for (const [field, value] of [
      ['Find:', 'Client'],
      ['Replace With:', 'Buyer'],
    ] as const) {
      const box = within(dialog).getByRole('combobox', { name: field });
      fireEvent.change(box, { target: { value } });
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
    await nowNamed('Buyer');
    act(closeFindReplace);
  },
  'by an import': async () => {
    importFile();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  },
};
const own = (way: string) => OWN_WAYS[way]?.();

/** Opens or closes the search of the model tree. */
const search = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Search' }));
};
const searchFor = (text: string) => {
  const field = screen.getByRole('searchbox', { name: 'Filter the model tree' });
  fireEvent.change(field, { target: { value: text } });
};
/** The tree shows only what a search finds, which is Client, whatever its name. */
async function filter() {
  await search();
  searchFor('Client');
  await waitFor(() => {
    expect(document.querySelectorAll('[role="treeitem"][title="Business"]')).toHaveLength(1);
    expect(rowOf(stored.name)?.querySelector('[class*="match"]')).not.toBeNull();
  });
  await readsSettled();
}

/** The user gave Client the name Buyer in one of those ways, and the row shows it. */
async function openRenamed(way: string) {
  await open();
  await own(way);
  await row('Buyer');
  await readsSettled();
}
const step = async (which: 'Undo' | 'Redo') => {
  const button = await screen.findByRole('button', { name: new RegExp(`^${which} `) });
  act(() => {
    button.click();
  });
};

/** The rename of the row that shows `from` is stored, or meets the notice of a conflict. */
async function expectStored(from: string) {
  await rename(from, 'Patron');
  await nowNamed('Patron');
  expect(notices()).toEqual([]);
}
async function expectConflict(from: string) {
  const [name, before] = [stored.name, sent.length];
  await rename(from, 'Patron');
  await waitFor(() => {
    expect(notices()).toEqual([CONFLICT]);
  });
  expect(stored.name).toBe(name);
  expect(sent).toHaveLength(before);
}

describe("a rename of a row that does not show the user's own name of the object yet (#677)", () => {
  const WAYS = Object.keys(OWN_WAYS);
  it.each(WAYS)(
    'is stored after one %s, at once and when all but the tree is read',
    async (way) => {
      await open();
      holdTree();
      await own(way);
      await nowNamed('Buyer');
      await rename('Client', 'Payer');
      await nowNamed('Payer');
      await othersRead();
      await expectStored('Client');
    },
  );

  it.each(WAYS)('is stored after an Undo of one %s', async (way) => {
    await openRenamed(way);
    holdTree();
    await step('Undo');
    await nowNamed('Client');
    await othersRead();
    await expectStored('Buyer');
  });

  it.each(WAYS)('is stored after a Redo of one %s', async (way) => {
    await openRenamed(way);
    await step('Undo');
    await row('Client');
    await readsSettled();
    holdTree();
    await step('Redo');
    await nowNamed('Buyer');
    await othersRead();
    await expectStored('Client');
  });

  it.each(['in the tree', 'by an import'])(
    'is stored when someone else changed the object otherwise since one %s',
    async (way) => {
      await open();
      holdTree();
      await own(way);
      await nowNamed('Buyer');
      await othersRead();
      byAnother({ documentation: 'Changed' });
      await expectStored('Client');
    },
  );

  it.each([
    ['the answer is lost', () => own('in the tree')],
    [
      'the answer of an import is lost',
      async () => {
        importFile();
        // The dialog tells of it itself.
        await nowNamed('Buyer');
        fireEvent.click(await screen.findByRole('button', { name: 'OK' }));
      },
    ],
  ])('is stored when %s, which may have been stored', async (_what, make) => {
    await open();
    holdTree();
    losesAnswer = true;
    await make();
    await nowNamed('Buyer');
    await othersRead();
    const told = notices();
    await rename('Client', 'Patron');
    await nowNamed('Patron');
    expect(notices()).toEqual(told);
  });

  it('is stored in the tree that a search filters', async () => {
    await open();
    await filter();
    holdTree();
    await own('in the tree');
    await nowNamed('Buyer');
    await othersRead();
    await expectStored('Client');
  });

  it('is stored when an own name was answered after its version was read', async () => {
    await open();
    holdTree();
    await own('in the tree');
    await nowNamed('Buyer');
    await othersRead();
    const { passed, open: answer } = gate();
    edits = passed;
    await rename('Client', 'Payer');
    const before = versionReads;
    await rename('Client', 'Patron');
    await waitFor(() => {
      expect(versionReads).toBe(before + 1);
    });
    await othersRead();
    expect(stored.name).toBe('Buyer');
    answer();
    await nowNamed('Patron');
    expect(sent).toEqual(['Buyer', 'Payer', 'Patron']);
    expect(notices()).toEqual([]);
  });

  it('is stored when a search shows what it found before the model was closed', async () => {
    await open();
    await filter();
    await search();
    await own('in the tree');
    await row('Buyer');
    await readsSettled();
    close();
    await endUnderWay();
    renderWithProviders(<Workbench modelId={MODEL} viewId={LAYERED} />, reads);
    await row('Business');
    await readsSettled();
    holdTree();
    await search();
    searchFor('Client');
    await expectStored('Client');
  });

  it('is stored for the model, and meets the name that someone else gave it', async () => {
    await open();
    holdTree();
    for (const name of ['Ours', 'Ours too']) {
      await rename(fixtures.model.name, name);
      await waitFor(() => {
        expect(modelName).toBe(name);
      });
      await othersRead();
    }
    expect(notices()).toEqual([]);
    modelName = 'Theirs';
    await rename(fixtures.model.name, 'Patron');
    await waitFor(() => {
      expect(notices()).toEqual([CONFLICT]);
    });
    expect(modelName).toBe('Theirs');
  });
});

describe("a rename of a row that does not show someone else's name of the object yet (#677)", () => {
  it('is a conflict', async () => {
    await open();
    byAnother({ name: 'Theirs' });
    await expectConflict('Client');
  });

  it('is one in the tree that a search filters', async () => {
    await open();
    await filter();
    byAnother({ name: 'Theirs' });
    await expectConflict('Client');
  });

  it("is one after the user's own name too", async () => {
    await open();
    holdTree();
    await own('in the tree');
    await nowNamed('Buyer');
    await othersRead();
    byAnother({ name: 'Theirs' });
    await expectConflict('Client');
  });

  it('is one when they gave back an own name that the user replaced since', async () => {
    await open();
    holdTree();
    await own('in the tree');
    await nowNamed('Buyer');
    await rename('Client', 'Payer');
    await nowNamed('Payer');
    await othersRead();
    byAnother({ name: 'Buyer' });
    await expectConflict('Client');
  });

  it.each([
    ['the model tree', () => undefined],
    ['the tree that a search filters', filter],
  ])(
    'is one when they gave back an own name that the row showed before, in %s',
    async (_which, show) => {
      await openRenamed('in the tree');
      await show();
      byAnother({ name: 'Theirs' });
      await shows('Theirs');
      byAnother({ name: 'Buyer' });
      await expectConflict('Theirs');
    },
  );

  it.each([
    ['the model tree', () => undefined],
    ['the tree that a search filters', filter],
  ])('is one when they gave the model back such a name, in %s', async (_which, show) => {
    await open();
    await show();
    await rename(fixtures.model.name, 'Ours');
    await row('Ours');
    await readsSettled();
    modelName = 'Theirs';
    await shows('Theirs');
    modelName = 'Ours';
    await rename('Theirs', 'Patron');
    await waitFor(() => {
      expect(notices()).toEqual([CONFLICT]);
    });
    expect(modelName).toBe('Ours');
  });
});
