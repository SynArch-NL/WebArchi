// @vitest-environment happy-dom

// What a second edit does in a panel that could not be read again after the first one (#596), in both
// shells, against an app-api that stores the edits and compares their versions:
// - a field shows what was applied in it, and the next text goes on from that (`model/appliedValue.ts`),
//   for as long as its own object is not read, and whatever other reads get;
// - a control that stores the whole of a value of which it changes a part waits until the panel is read
//   again: a legend, the line and the arrows of a connection, the font, a cell of the properties;
// - a browser that is offline holds the reads, which is no answer either.

import { onlineManager, useQuery, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { Operation, OperationRequest, ViewContent } from '@webarchi/app-api-client';
import { DEFAULT_LEGEND_OPTIONS, legendOptionsString, type LegendOptions } from '@webarchi/core';
import { expectations } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { conceptQuery } from '../src/api/queries.ts';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { ConceptDetails } from '../src/touch/ObjectDetails.tsx';
import { ComponentDetails } from '../src/touch/ViewDetails.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import { failReads, notes, readAgain, settled } from './failingReads.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const CLIENT = '1337';
const CUSTOMER = '521';
const LEGEND = 'a-legend';
const NOTE = 'a-note';
const LINE = 'a-line';
const STARTING = 'The app-api is starting';

useFixtureServer();
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

/** The options of the legend at first. */
const OPTIONS: LegendOptions = { ...DEFAULT_LEGEND_OPTIONS, relations: false, sortMethod: 0 };

type Fields = Record<string, unknown>;
type Single = Exclude<Operation, { type: 'compound' }>;
interface Property {
  readonly key: string;
  readonly value: string;
}

/** What an operation sets of the object that it names. */
function changeOf(operation: Single, before: Fields): Fields {
  switch (operation.type) {
    case 'rename':
      return { name: operation.name };
    case 'setDocumentation':
      return { documentation: operation.documentation };
    case 'setContent':
      return { content: operation.content };
    case 'setFormat': {
      const { connectionStyle, ...formats } = operation.formats;
      return { ...formats, ...(connectionStyle === undefined ? {} : { type: connectionStyle }) };
    }
    case 'setProperty':
      return {
        properties: (before.properties as readonly Property[]).map((property, index) =>
          index === operation.index
            ? { key: operation.key ?? property.key, value: operation.value ?? property.value }
            : property,
        ),
      };
    default:
      throw new Error(`The stored model knows no ${operation.type}`);
  }
}

/** Two concepts and three components of the Layered View as stored, each at a version of its content. */
function storedModel() {
  const stored: Record<string, Fields> = {
    [CLIENT]: {
      name: 'Client',
      documentation: '',
      properties: [{ key: 'owner', value: 'noor' }],
    },
    [CUSTOMER]: { documentation: '' },
    [LEGEND]: { eClass: 'DiagramModelNote', legend: OPTIONS },
    [NOTE]: { eClass: 'DiagramModelNote', content: '' },
    [LINE]: { eClass: 'DiagramModelConnection', source: LEGEND, target: NOTE },
  };
  const model = {
    stored,
    /** The status of each edit; 0 for one that got no answer at all. */
    statuses: [] as number[],
    /** What the next edits get in place of being made. */
    refusals: [] as (() => Response)[],
    /** Called as an edit is made, before its answer. */
    made: (): void => undefined,
  };
  const versionOf = (id: string) => JSON.stringify(stored[id]);
  const drawn = (id: string): Fields => {
    const { legend, ...own } = stored[id] ?? {};
    const value = legend === undefined ? undefined : legendOptionsString(legend as LegendOptions);
    return {
      id,
      bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
      ...own,
      ...(value === undefined ? {} : { features: [{ eClass: 'Feature', name: 'legend', value }] }),
    };
  };
  server.use(
    http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, () =>
      HttpResponse.json({
        ...fixtures.concepts[CLIENT],
        ...stored[CLIENT],
        version: versionOf(CLIENT),
      }),
    ),
    http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () => {
      const content = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as ViewContent;
      const { children } = content.view as unknown as { children: Fields[] };
      children.push({ ...drawn(LEGEND), sourceConnections: [drawn(LINE)] }, drawn(NOTE));
      const versions = Object.fromEntries([LEGEND, NOTE, LINE].map((id) => [id, versionOf(id)]));
      return HttpResponse.json({ ...content, versions: { ...content.versions, ...versions } });
    }),
    http.get(`*/api/models/${MODEL}/versions`, ({ request }) =>
      HttpResponse.json({
        items: new URL(request.url).searchParams
          .getAll('ids')
          .map((id) => ({ target: { kind: 'concept', id }, version: versionOf(id) })),
        missing: [],
      }),
    ),
    http.post(`*/api/models/${MODEL}/operations`, async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      const refusal = model.refusals.shift()?.();
      if (refusal !== undefined) {
        model.statuses.push(refusal.status);
        return refusal;
      }
      const named = expectations(operation).map(({ target, expected }) => ({
        target,
        id: target.kind === 'model' ? '' : target.id,
        expected,
      }));
      if (named.some(({ id, expected }) => expected !== versionOf(id))) {
        model.statuses.push(409);
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }
      const before = stored[CLIENT]?.name;
      const singles = operation.type === 'compound' ? operation.operations : [operation];
      singles.forEach((single, at) => {
        const id = named[at]?.id ?? '';
        stored[id] = { ...stored[id], ...changeOf(single, stored[id] ?? {}) };
      });
      model.statuses.push(200);
      model.made();
      return HttpResponse.json({
        ...recorded.renameResult,
        versions: named.map(({ target, id }) => ({ target, version: versionOf(id) })),
        // The name of Client is all that is undone here.
        inverse:
          operation.type === 'rename'
            ? { ...operation, name: before, expected: versionOf(CLIENT) }
            : operation,
      });
    }),
  );
  return model;
}

/** Another object that the screen shows beside the panel, until it is closed. */
function Beside() {
  const [open, setOpen] = useState(true);
  return open ? (
    <>
      <Another />
      <button
        type="button"
        onClick={() => {
          setOpen(false);
        }}
      >
        Close the other
      </button>
    </>
  ) : null;
}
const Another = () => <p>{useQuery(conceptQuery(MODEL, CUSTOMER)).data?.name}</p>;

function Choose({ selection }: { selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection);
      }}
    >
      Choose
    </button>
  );
}

const concept = (id: string): Selected => ({
  id,
  kind: 'element',
  type: 'BusinessActor',
  label: id,
});
const figure = (id: string): Selected => ({
  id,
  kind: 'component',
  type: 'DiagramModelNote',
  label: id,
  component: { viewId: LAYERED, id },
});

/** Shows objects in the classic panel, with its messages. */
function workbench(...selection: readonly Selected[]): QueryClient {
  const { client } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      <UndoRedo />
      <Choose selection={selection} />
      <PropertiesPanel />
      <Beside />
      <Notices />
    </WorkbenchProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  return client;
}

/** Shows an object in the touch shell, with its messages. */
function touch(id: string): QueryClient {
  const props = { modelId: MODEL, canEdit: true, onOpenView: () => undefined };
  return renderWithProviders(
    <EditingProvider modelId={MODEL} canEdit>
      <UndoRedo />
      {id === CLIENT ? (
        <ConceptDetails {...props} conceptId={CLIENT} onChoose={() => undefined} />
      ) : (
        <ComponentDetails {...props} viewId={LAYERED} componentId={id} />
      )}
      <Beside />
      <Notices />
    </EditingProvider>,
  ).client;
}

const SHELLS = [
  {
    shell: 'the workbench',
    show: (id: string) => workbench(id === CLIENT ? concept(id) : figure(id)),
  },
  { shell: 'the touch shell', show: touch },
];

/** The messages of the edits that were not made. */
const notices = () =>
  [...document.querySelectorAll('section[aria-label="Messages"] [role="alert"] > span')].map(
    (each) => each.textContent,
  );

type TextField = HTMLInputElement | HTMLTextAreaElement;
const fieldOf = (name: RegExp) => screen.findByRole<TextField>('textbox', { name });
const documentation = () => fieldOf(/^Documentation:?$/);

/** Types a text in a field, and leaves the field. */
async function type(field: TextField, text: string) {
  field.focus();
  fireEvent.input(field, { target: { value: text } });
  fireEvent.blur(field);
  await settled();
}
/** Types a text after what the field shows, and leaves the field. */
const typeOn = (field: TextField, text: string) => type(field, `${field.value}${text}`);

/** Fails the reads of the model's objects, as after an edit, and answers them again. */
function failing() {
  const answer = failReads(/\/(concepts|views)\//);
  return async (client: QueryClient) => {
    answer();
    await readAgain(client);
  };
}

describe.each(SHELLS)('a text in $shell after an own edit that is not read (#596)', ({ show }) => {
  it.each([
    { text: 'the documentation of a concept', id: CLIENT, name: /^Documentation:?$/ },
    { text: "a note's text", id: NOTE, name: /^(Content:|Text)$/ },
  ])('stays in its field, and the next one goes on from it: $text', async ({ id, name }) => {
    const { stored, statuses } = storedModel();
    const client = show(id);
    const field = await fieldOf(name);
    await settled();
    const answer = failing();
    await typeOn(field, 'One.');
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('One.');
    expect(notes()).toEqual([STARTING]);

    await typeOn(field, ' Two.');
    await readAgain(client);
    expect(field.value).toBe('One. Two.');
    // Also when the user takes all of it back, which is what the panel had read.
    await type(field, '');
    await typeOn(field, 'Three.');
    expect(statuses).toEqual([200, 200, 200, 200]);
    expect(Object.values(stored[id] ?? {})).toContain('Three.');
    expect(notices()).toEqual([]);

    await answer(client);
    expect(field.value).toBe('Three.');
    expect(notes()).toEqual([]);
  });

  it.each([
    { write: 'a 503', refuse: () => refused(503, 'Unavailable', STARTING) },
    { write: 'a 429', refuse: () => refused(429, 'TooManyRequests', 'Try again later') },
    { write: 'no connection', refuse: () => HttpResponse.error() },
    { write: 'WritesDisabled', refuse: () => refused(503, 'WritesDisabled', 'No writes') },
  ])('goes on from the text typed also after a write that got $write', async ({ refuse }) => {
    const model = storedModel();
    const client = show(CLIENT);
    const field = await documentation();
    await settled();
    const answer = failing();
    await typeOn(field, 'One.');
    model.refusals.push(refuse, refuse);
    await typeOn(field, ' Two.');
    expect(notices()).toHaveLength(1);
    expect(field.value).toBe('One. Two.');
    // The same text again is another try.
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await settled();
    await typeOn(field, ' Three.');
    await answer(client);
    await typeOn(field, ' Four.');
    const { status } = refuse();
    expect(model.statuses).toEqual([200, status, status, 200, 200]);
    expect(model.stored[CLIENT]?.documentation).toBe('One. Two. Three. Four.');
    expect(field.value).toBe('One. Two. Three. Four.');
  });

  it('gives way to the stored text once the read is answered with another one', async () => {
    const { stored } = storedModel();
    const client = show(CLIENT);
    const field = await documentation();
    await settled();
    const answer = failing();
    await typeOn(field, 'One.');
    // Someone else sets the text back, so that the read brings what the panel had read before.
    stored[CLIENT] = { ...stored[CLIENT], documentation: '' };
    expect(field.value).toBe('One.');
    await answer(client);
    expect(field.value).toBe('');
  });

  it('conflicts with a change by someone else, and stays until the panel is read again', async () => {
    const { stored, statuses } = storedModel();
    const client = show(CLIENT);
    const field = await documentation();
    await settled();
    const answer = failing();
    await typeOn(field, 'One.');
    stored[CLIENT] = { ...stored[CLIENT], documentation: 'Theirs.' };
    await typeOn(field, ' Two.');
    expect(statuses).toEqual([200, 409]);
    expect(field.value).toBe('One. Two.');
    await answer(client);
    expect(field.value).toBe('Theirs.');
  });

  it('conflicts after an Undo of another edit of the object, and takes nothing back', async () => {
    const { stored, statuses } = storedModel();
    const client = show(CLIENT);
    const field = await documentation();
    await settled();
    const answer = failing();
    await typeOn(field, 'One.');
    await typeOn(await fieldOf(/^Name:?$/), 's');
    fireEvent.click(screen.getByRole('button', { name: /^Undo Rename/ }));
    await settled();
    await typeOn(field, ' Two.');
    expect(statuses).toEqual([200, 200, 200, 409]);
    expect(stored[CLIENT]).toMatchObject({ name: 'Client', documentation: 'One.' });
    expect(field.value).toBe('One. Two.');
    await answer(client);
    expect(field.value).toBe('One.');
    await typeOn(field, ' Two.');
    expect(stored[CLIENT]).toMatchObject({ documentation: 'One. Two.' });
  });

  it.each([
    { other: 'another object gets no answer', which: /\/concepts\/521$/ },
    {
      other: 'another object is gone for good',
      which: /\/concepts\/521$/,
      fails: () => refused(404, 'ConceptNotFound', 'No concept 521'),
    },
    { other: 'another one that got no answer was closed', which: /\/521$/, closed: true },
    { other: 'the relations of the concept get no answer', which: /\/concepts\/1337\/relations$/ },
  ])('goes by the read of its own object while $other', async ({ which, fails, closed }) => {
    const { stored, statuses } = storedModel();
    const client = show(CLIENT);
    const field = await documentation();
    await settled();
    failReads(which, fails);
    await readAgain(client);
    if (closed === true) {
      fireEvent.click(screen.getByRole('button', { name: 'Close the other' }));
    }
    await typeOn(field, 'One.');
    stored[CLIENT] = { ...stored[CLIENT], name: 'Theirs' };
    // The conflict has the object read again, from which the next text goes on.
    await typeOn(field, ' Two.');
    expect(field.value).toBe('One.');
    await typeOn(field, ' Three.');
    expect(statuses).toEqual([200, 409, 200]);
    expect(stored[CLIENT]).toMatchObject({ name: 'Theirs', documentation: 'One. Three.' });
  });

  it('stays while the browser is offline, with the note, until the read that waited is answered', async () => {
    const model = storedModel();
    model.made = () => {
      onlineManager.setOnline(false);
    };
    show(CLIENT);
    const field = await documentation();
    await settled();
    await typeOn(field, 'One.');
    const kept = () => {
      expect(field.value).toBe('One.');
      expect(notes()).toEqual(['The browser is offline.']);
    };
    kept();
    // Online again, the read is under way, and has no answer yet.
    const read = gate();
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/*`, async () => {
        await read.passed;
        return undefined;
      }),
    );
    await act(async () => {
      onlineManager.setOnline(true);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    kept();
    read.open();
    await settled();
    expect(field.value).toBe('One.');
    expect(notes()).toEqual([]);
    model.made = () => undefined;
    await typeOn(field, ' Two.');
    expect(model.statuses).toEqual([200, 200]);
    expect(model.stored[CLIENT]?.documentation).toBe('One. Two.');
  });
});

describe('a value of the user properties in the touch shell (#596)', () => {
  it('goes on from the one applied, also after a write that failed', async () => {
    const { stored, statuses, refusals } = storedModel();
    touch(CLIENT);
    const value = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Value of owner' });
    await settled();
    failing();
    await typeOn(value, ' and mila');
    refusals.push(() => refused(503, 'Unavailable', STARTING));
    await typeOn(value, ' and lars');
    await typeOn(value, ' and eva');
    expect(statuses).toEqual([200, 503, 200]);
    expect(stored[CLIENT]?.properties).toEqual([
      { key: 'owner', value: 'noor and mila and lars and eva' },
    ]);
  });
});

describe('the classic panel after an own edit that is not read (#596)', () => {
  const openTab = async (name: string) => {
    fireEvent.click(await screen.findByRole('tab', { name }));
    await settled();
  };
  const theFont = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Choose the font' });

  it('goes on from the text applied to all of several objects', async () => {
    const { stored } = storedModel();
    workbench(concept(CLIENT), concept(CUSTOMER));
    const field = await documentation();
    await settled();
    failing();
    await typeOn(field, 'One.');
    await typeOn(field, ' Two.');
    const texts = [CLIENT, CUSTOMER].map((id) => stored[id]?.documentation);
    expect(texts).toEqual(['One. Two.', 'One. Two.']);
  });

  it('goes by the concept in its fields while the view of its figure gets no answer', async () => {
    const { stored, statuses } = storedModel();
    workbench({ ...concept(CLIENT), component: { viewId: LAYERED, id: NOTE } });
    const field = await documentation();
    await settled();
    failReads(/\/views\//);
    await typeOn(field, 'One.');
    expect(notes()).toEqual([STARTING]);
    stored[CLIENT] = { ...stored[CLIENT], name: 'Theirs' };
    await typeOn(field, ' Two.');
    await typeOn(field, ' Three.');
    expect(statuses).toEqual([200, 409, 200]);
    // The tab of the figure is the one that waits.
    await openTab('Appearance');
    expect(theFont().disabled).toBe(true);
  });

  it('opens no cell of the properties, but lets one that is open go on', async () => {
    const { stored, statuses } = storedModel();
    const client = workbench(concept(CLIENT));
    await openTab('Properties');
    const open = async (cell: string) => {
      fireEvent.doubleClick(screen.getByRole('cell', { name: cell }));
      await settled();
      return screen.queryByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    };
    const value = (await open('noor')) ?? document.createElement('input');
    fireEvent.input(value, { target: { value: 'mila' } });
    const answer = failing();
    await readAgain(client);
    expect(value.isConnected).toBe(true);
    expect(value.value).toBe('mila');
    fireEvent.keyDown(value, { key: 'Enter' });
    await settled();
    expect(stored[CLIENT]?.properties).toEqual([{ key: 'owner', value: 'mila' }]);
    // The table shows the value from before, on which another text would take this one back.
    expect(await open('noor')).toBeNull();
    await answer(client);
    expect((await open('mila'))?.value).toBe('mila');
    expect(statuses).toEqual([200]);
  });

  it('holds the line and the arrows of a connection, and stores the later one of two widths', async () => {
    const { stored, statuses } = storedModel();
    const client = workbench(figure(LINE));
    await openTab('Appearance');
    const answer = failing();
    const list = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name });
    const choose = async (name: string, index: string) => {
      fireEvent.change(list(name), { target: { value: index } });
      await settled();
    };
    const parts = () =>
      ['Line Style', 'Head Arrow', 'Tail Arrow'].map((name) => list(name).disabled);
    expect(parts()).toEqual([false, false, false]);
    await choose('Line Style', '1');
    expect(parts()).toEqual([true, true, true]);
    const dashed = stored[LINE]?.type;
    await choose('Line Width', '3');
    await choose('Line Width', '2');
    expect(statuses).toEqual([200, 200, 200]);
    expect(stored[LINE]).toMatchObject({ type: dashed, lineWidth: 2 });
    await answer(client);
    expect(parts()).toEqual([false, false, false]);
  });

  it('opens no font dialog, which would take a colour of the font back', async () => {
    const { stored, statuses } = storedModel();
    const client = workbench(figure(NOTE));
    await openTab('Appearance');
    const swatch = screen.getByLabelText<HTMLInputElement>('Choose Font Colour');
    const answer = failing();
    expect(theFont().disabled).toBe(false);
    for (const colour of ['#00008b', '#8b0000']) {
      fireEvent.input(swatch, { target: { value: colour } });
      fireEvent.change(swatch);
      await settled();
      expect(theFont().disabled).toBe(true);
      expect(swatch.value).toBe(colour);
    }
    expect(statuses).toEqual([200, 200]);
    expect(stored[NOTE]).toMatchObject({ fontColor: '#8b0000' });
    await answer(client);
    expect(theFont().disabled).toBe(false);
  });
});

describe.each(SHELLS)('the options of a legend in $shell (#596)', ({ show }) => {
  const list = (name: RegExp) => screen.getByRole<HTMLSelectElement>('combobox', { name });
  const number = (name: RegExp) => screen.getByRole<HTMLInputElement>('spinbutton', { name });
  const boxes = () => screen.getAllByRole<HTMLInputElement>('checkbox');
  /** Which controls wait: the boxes, the two lists, and the two numbers. */
  const waiting = () => [
    ...new Set(boxes().map((each) => each.disabled)),
    ...[list(/^Sort/), list(/^Colour/), number(/^Rows/), number(/^Width/)].map(
      (each) => each.disabled,
    ),
  ];
  const showLegend = async () => {
    const client = show(LEGEND);
    await screen.findAllByRole('checkbox');
    await settled();
    return client;
  };

  it('wait until the view is read again, and are built on what it brings', async () => {
    const { stored, statuses } = storedModel();
    const client = await showLegend();
    const answer = failing();
    expect(waiting()).toEqual([false, false, false, false, false]);
    // Relationships of the concepts.
    const relations = () => boxes()[1] ?? document.createElement('input');
    fireEvent.click(relations());
    await settled();
    expect(statuses).toEqual([200]);
    expect(notes()).toEqual([STARTING]);
    expect(waiting()).toEqual([true, true, true, true, true]);
    await answer(client);
    expect(waiting()).toEqual([false, false, false, false, false]);
    expect(relations().checked).toBe(true);
    fireEvent.change(list(/^Sort/), { target: { value: '1' } });
    await settled();
    expect(stored[LEGEND]?.legend).toEqual({ ...OPTIONS, relations: true, sortMethod: 1 });
  });

  it('let a number that is being typed go on, with its focus, and wait after it', async () => {
    const { stored } = storedModel();
    const client = await showLegend();
    const field = number(/^Rows/);
    field.focus();
    fireEvent.input(field, { target: { value: '1' } });
    failing();
    await readAgain(client);
    expect(waiting()).toEqual([true, true, true, false, true]);
    expect(document.activeElement).toBe(field);
    fireEvent.input(field, { target: { value: '12' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await settled();
    expect(stored[LEGEND]?.legend).toEqual({ ...OPTIONS, rowsPerColumn: 12 });
    expect(field.value).toBe('12');
    expect(field.disabled).toBe(true);
  });
});
