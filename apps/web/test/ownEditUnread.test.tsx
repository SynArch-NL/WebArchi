// @vitest-environment happy-dom

// What a second edit does on a panel that stays while the read after the first one gets no answer
// (#596), in both shells, against an app-api that stores the edits and compares their versions:
// - a field shows what was applied in it, and the next text goes on from that;
// - a field, a cell, or a format that shows what was stored before the first edit does not take that
//   edit back: it meets the conflict, whose message names the user's own change;
// - the options of a legend are all kept, whatever the reads get (#570);
// - a choice, a new row, and a removal are the user's later ones, and are made.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest, ViewContent } from '@webarchi/app-api-client';
import { DEFAULT_LEGEND_OPTIONS, legendOptionsString, type LegendOptions } from '@webarchi/core';
import { expectations } from '@webarchi/editing';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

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
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const CLIENT = '1337';
const CUSTOMER = '521';
const LEGEND = 'a-legend';
const NOTE = 'a-note';
const LINE = 'a-line';
const STARTING = 'The app-api is starting';
const OWN_CHANGE =
  'was not done: it was made on what showed from before an earlier change of your own';

useFixtureServer();
afterEach(() => {
  cleanup();
});

/** The options of the legend at first. */
const OPTIONS: LegendOptions = { ...DEFAULT_LEGEND_OPTIONS, relations: false, sortMethod: 0 };

type Fields = Record<string, unknown>;
type Single = Exclude<Operation, { type: 'compound' }>;
interface Property {
  readonly key: string;
  readonly value: string;
}

/** Client and three components of the Layered View as stored, each at a version of its content. */
function storedModel() {
  const stored: Record<string, Fields> = {
    [CLIENT]: { documentation: '', properties: [{ key: 'owner', value: 'noor' }], strength: '' },
    [CUSTOMER]: { documentation: '', properties: [] },
    [LEGEND]: { eClass: 'DiagramModelNote', legend: OPTIONS },
    [NOTE]: { eClass: 'DiagramModelNote', content: '' },
    [LINE]: { eClass: 'DiagramModelConnection', source: LEGEND, target: NOTE },
  };
  const statuses: number[] = [];
  const versionOf = (id: string) => JSON.stringify(stored[id]);
  /** Makes an operation on one object. */
  const make = (operation: Single) => {
    const [expectation] = expectations(operation);
    if (expectation === undefined || expectation.target.kind === 'model') {
      throw new Error(`The stored model knows no ${operation.type}`);
    }
    const { id } = expectation.target;
    if (expectation.expected !== versionOf(id)) {
      return undefined;
    }
    const before = stored[id] ?? {};
    const properties = (before.properties ?? []) as readonly Property[];
    const changed = ((): Fields => {
      switch (operation.type) {
        case 'setDocumentation':
          return { documentation: operation.documentation };
        case 'setContent':
          return { content: operation.content };
        case 'setFormat': {
          const { connectionStyle, ...formats } = operation.formats;
          return {
            ...formats,
            ...(connectionStyle === undefined ? {} : { type: connectionStyle }),
          };
        }
        case 'setProperty':
          return {
            properties: properties.map((property, index) =>
              index === operation.index
                ? { key: operation.key ?? property.key, value: operation.value ?? property.value }
                : property,
            ),
          };
        case 'addProperty':
          return { properties: [...properties, { key: operation.key, value: operation.value }] };
        case 'removeProperty':
          return { properties: properties.filter((_each, index) => index !== operation.index) };
        case 'setProperties':
          return { properties: operation.properties };
        default:
          throw new Error(`The stored model knows no ${operation.type}`);
      }
    })();
    stored[id] = { ...before, ...changed };
    return id;
  };
  const component = (id: string): Fields => {
    const { legend, ...own } = stored[id] ?? {};
    return {
      id,
      bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
      ...own,
      ...(legend === undefined
        ? {}
        : {
            features: [
              {
                eClass: 'Feature',
                name: 'legend',
                value: legendOptionsString(legend as LegendOptions),
              },
            ],
          }),
    };
  };
  server.use(
    http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, () =>
      HttpResponse.json({
        ...fixtures.concepts[CLIENT],
        ...stored[CLIENT],
        strength: undefined,
        version: versionOf(CLIENT),
      }),
    ),
    http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () => {
      const content = JSON.parse(JSON.stringify(fixtures.views[LAYERED])) as ViewContent;
      const children = (content.view as unknown as { children: Fields[] }).children;
      children.push(
        { ...component(LEGEND), sourceConnections: [component(LINE)] },
        component(NOTE),
      );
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
      const singles = operation.type === 'compound' ? operation.operations : [operation];
      const before = { ...stored };
      const ids = singles.map(make);
      if (ids.includes(undefined)) {
        Object.assign(stored, before);
        statuses.push(409);
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }
      statuses.push(200);
      return HttpResponse.json({
        ...recorded.renameResult,
        versions: ids.flatMap((id = '') => ({
          target: { kind: [CLIENT, CUSTOMER].includes(id) ? 'concept' : 'component', id },
          version: versionOf(id),
        })),
        // The inverse of a legend's options, which is all that is undone here.
        inverse:
          operation.type === 'setFormat' && operation.formats.legend !== undefined
            ? {
                ...operation,
                formats: { legend: before[LEGEND]?.legend },
                expected: versionOf(LEGEND),
              }
            : operation,
      });
    }),
  );
  return { stored, statuses };
}

/** Shows what is in it, and takes it away and shows it again at a press. */
function ShownAgain({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(0);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setShown(shown + 1);
        }}
      >
        Show it again
      </button>
      <div key={shown}>{children}</div>
    </>
  );
}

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

const inView = (id: string, type: string): Selected => ({
  id,
  kind: 'component',
  type,
  label: id,
  component: { viewId: LAYERED, id },
});
const SELECTED: Readonly<Record<string, Selected>> = {
  [CLIENT]: { id: CLIENT, kind: 'element', type: 'BusinessActor', label: 'Client' },
  [CUSTOMER]: { id: CUSTOMER, kind: 'element', type: 'BusinessActor', label: 'Customer' },
  [LEGEND]: inView(LEGEND, 'DiagramModelLegend'),
  [NOTE]: inView(NOTE, 'DiagramModelNote'),
  [LINE]: inView(LINE, 'DiagramModelConnection'),
};

/** Shows an object in a shell, with its messages. */
const SHELLS = [
  {
    shell: 'the workbench',
    show: (id: string, ...others: readonly string[]) => {
      const { client } = renderWithProviders(
        <WorkbenchProvider access={OWNER} modelId={MODEL}>
          <UndoRedo />
          <Choose selection={[id, ...others].map((each) => SELECTED[each] ?? inView(each, ''))} />
          <ShownAgain>
            <PropertiesPanel />
          </ShownAgain>
          <Notices />
        </WorkbenchProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
      return client;
    },
  },
  {
    shell: 'the touch shell',
    show: (id: string) => {
      const { client } = renderWithProviders(
        <EditingProvider modelId={MODEL} canEdit>
          <UndoRedo />
          <ShownAgain>
            {id === CLIENT ? (
              <ConceptDetails
                modelId={MODEL}
                conceptId={CLIENT}
                canEdit
                onChoose={() => undefined}
                onOpenView={() => undefined}
              />
            ) : (
              <ComponentDetails
                modelId={MODEL}
                viewId={LAYERED}
                componentId={id}
                canEdit
                onOpenView={() => undefined}
              />
            )}
          </ShownAgain>
          <Notices />
        </EditingProvider>,
      );
      return client;
    },
  },
];
const [WORKBENCH, TOUCH] = SHELLS as [(typeof SHELLS)[number], (typeof SHELLS)[number]];

/** The messages of the edits that were not made. */
const notices = () =>
  [...document.querySelectorAll('section[aria-label="Messages"] [role="alert"] > span')].map(
    (each) => each.textContent,
  );

/** Types a text after what the field shows, and leaves the field. */
async function typeOn(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  field.focus();
  fireEvent.input(field, { target: { value: `${field.value}${text}` } });
  fireEvent.blur(field);
  await settled();
}

const showAgain = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Show it again' }));
  await settled();
};

/** Fails the reads of the model's objects, as after an edit, and answers them again. */
function failing() {
  const answer = failReads(/\/(concepts|views)\//);
  return async (client: QueryClient) => {
    answer();
    await readAgain(client);
  };
}

/** The texts that a panel edits in place, by the object that has them. */
const TEXTS = [
  {
    text: 'the documentation of a concept',
    id: CLIENT,
    label: /^Documentation:?$/,
    key: 'documentation',
  },
  { text: "a note's text", id: NOTE, label: /^(Content:|Text)$/, key: 'content' },
];

describe.each(SHELLS)('a text in $shell after an own edit that is not read (#596)', (shell) => {
  describe.each(TEXTS)('$text', ({ id, label, key }) => {
    const theField = () => screen.findByRole<HTMLTextAreaElement>('textbox', { name: label });

    it('stays in its field, and the next one goes on from it', async () => {
      const { stored, statuses } = storedModel();
      const client = shell.show(id);
      const field = await theField();
      await settled();
      const answer = failing();
      await typeOn(field, 'One.');
      expect(stored[id]?.[key]).toBe('One.');
      expect(field.isConnected).toBe(true);
      expect(field.value).toBe('One.');
      expect(notes()).toEqual([STARTING]);

      await typeOn(field, ' Two.');
      await readAgain(client);
      expect(field.value).toBe('One. Two.');
      expect(stored[id]?.[key]).toBe('One. Two.');
      await typeOn(field, ' Three.');
      expect(stored[id]?.[key]).toBe('One. Two. Three.');
      expect(statuses).toEqual([200, 200, 200]);
      expect(notices()).toEqual([]);

      await answer(client);
      expect(field.value).toBe('One. Two. Three.');
      expect(notes()).toEqual([]);
    });

    it('is not overwritten by one typed on the text from before, in a field that shows this', async () => {
      const { stored, statuses } = storedModel();
      const client = shell.show(id);
      await settled();
      const answer = failing();
      await typeOn(await theField(), 'One.');
      await showAgain();
      expect((await theField()).value).toBe('');
      expect(notes()).toEqual([STARTING]);
      await typeOn(await theField(), 'Two.');
      expect(statuses).toEqual([200, 409]);
      expect(stored[id]?.[key]).toBe('One.');
      expect(notices()).toEqual([expect.stringContaining(OWN_CHANGE)]);
      // A refused text goes on from nothing that is stored.
      await typeOn(await theField(), ' Three.');
      expect(statuses).toEqual([200, 409, 409]);
      // The same text takes nothing back.
      const again = await theField();
      fireEvent.input(again, { target: { value: 'One.' } });
      fireEvent.blur(again);
      await settled();
      expect(statuses).toEqual([200, 409, 409, 200]);

      await answer(client);
      expect((await theField()).value).toBe('One.');
      await typeOn(await theField(), ' Four.');
      expect(stored[id]?.[key]).toBe('One. Four.');
    });

    it('is not overwritten by one of which the typing began before the read was answered', async () => {
      const { stored, statuses } = storedModel();
      const client = shell.show(id);
      await settled();
      const answer = failing();
      await typeOn(await theField(), 'One.');
      await showAgain();
      const field = await theField();
      fireEvent.input(field, { target: { value: 'Two.' } });
      await answer(client);
      expect(field.value).toBe('Two.');
      fireEvent.blur(field);
      await settled();
      expect(statuses).toEqual([200, 409]);
      expect(stored[id]?.[key]).toBe('One.');
    });
  });

  it('gives way to the stored text once the read is answered with another one', async () => {
    const { stored } = storedModel();
    const client = shell.show(CLIENT);
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
      name: /^Documentation:?$/,
    });
    await settled();
    const answer = failing();
    await typeOn(field, 'One.');
    // Someone else sets the text back, so that the read brings what the panel had read before.
    stored[CLIENT] = { ...stored[CLIENT], documentation: '' };
    expect(field.value).toBe('One.');
    await answer(client);
    expect(field.value).toBe('');
  });

  it('is a conflict that names someone else when someone else changed the object', async () => {
    const { stored, statuses } = storedModel();
    const client = shell.show(CLIENT);
    const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
      name: /^Documentation:?$/,
    });
    await settled();
    failing();
    await typeOn(field, 'One.');
    stored[CLIENT] = { ...stored[CLIENT], documentation: 'Theirs.' };
    await readAgain(client);
    await typeOn(field, ' Two.');
    expect(statuses).toEqual([200, 409]);
    expect(stored[CLIENT]).toMatchObject({ documentation: 'Theirs.' });
    expect(notices()).toEqual([expect.stringContaining('perhaps by someone else')]);
  });
});

describe('a text of several objects after an own edit that is not read (#596)', () => {
  it('goes on from the one applied to all of them', async () => {
    const { stored, statuses } = storedModel();
    WORKBENCH.show(CLIENT, CUSTOMER);
    const field = () =>
      screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Documentation:' });
    await field();
    await settled();
    failing();
    await typeOn(await field(), 'One.');
    await typeOn(await field(), ' Two.');
    const texts = () => [CLIENT, CUSTOMER].map((id) => stored[id]?.documentation);
    expect(texts()).toEqual(['One. Two.', 'One. Two.']);
    await showAgain();
    await typeOn(await field(), 'Three.');
    expect(statuses).toEqual([200, 200, 409]);
    expect(texts()).toEqual(['One. Two.', 'One. Two.']);
  });
});

describe('the user properties after an own edit that is not read (#596)', () => {
  const row = (properties: unknown) => properties as readonly Property[];

  /** Edits the value of the first row in the classic table. */
  async function editValue(from: string, to: string) {
    fireEvent.doubleClick(screen.getByRole('cell', { name: from }));
    const cell = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    expect(cell.value).toBe(from);
    fireEvent.input(cell, { target: { value: to } });
    fireEvent.keyDown(cell, { key: 'Enter' });
    await settled();
  }

  it('does not overwrite a value from the table, which shows the one from before', async () => {
    const { stored, statuses } = storedModel();
    const client = WORKBENCH.show(CLIENT);
    fireEvent.click(await screen.findByRole('tab', { name: 'Properties' }));
    await screen.findByRole('table');
    await settled();
    const answer = failing();
    await editValue('noor', 'mila');
    await editValue('noor', 'noor and lars');
    expect(statuses).toEqual([200, 409]);
    expect(stored[CLIENT]?.properties).toEqual([{ key: 'owner', value: 'mila' }]);
    expect(notices()).toEqual([expect.stringContaining(OWN_CHANGE)]);
    // Its name is another part of the row, and is set beside the value.
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'owner' }));
    const cell = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Property name' });
    fireEvent.input(cell, { target: { value: 'steward' } });
    fireEvent.keyDown(cell, { key: 'Enter' });
    await settled();
    expect(stored[CLIENT]?.properties).toEqual([{ key: 'steward', value: 'mila' }]);
    await answer(client);
    expect(screen.getByRole('cell', { name: 'mila' })).toBeTruthy();
  });

  it('goes on from a value that its field in the touch shell shows, but not from an older one', async () => {
    const { stored, statuses } = storedModel();
    TOUCH.show(CLIENT);
    const value = () => screen.findByRole<HTMLInputElement>('combobox', { name: 'Value of owner' });
    await value();
    await settled();
    failing();
    await typeOn(await value(), ' and mila');
    await typeOn(await value(), ' and lars');
    expect(row(stored[CLIENT]?.properties)[0]?.value).toBe('noor and mila and lars');
    await showAgain();
    expect((await value()).value).toBe('noor');
    await typeOn(await value(), ' alone');
    expect(statuses).toEqual([200, 200, 409]);
    expect(row(stored[CLIENT]?.properties)[0]?.value).toBe('noor and mila and lars');
  });

  it.each(SHELLS)(
    'adds a row for each New in $shell, and refuses what goes by a place after that',
    async ({ shell, show }) => {
      const { stored, statuses } = storedModel();
      show(CLIENT);
      await settled();
      if (shell === 'the workbench') {
        fireEvent.click(await screen.findByRole('tab', { name: 'Properties' }));
      }
      const press = async (name: string) => {
        fireEvent.click(await screen.findByRole('button', { name }));
        await settled();
      };
      failing();
      await press('New');
      await press('New');
      const added = [
        { key: 'owner', value: 'noor' },
        ...[1, 2].map(() => ({ key: '', value: '' })),
      ];
      expect(stored[CLIENT]?.properties).toEqual(added);
      if (shell === 'the workbench') {
        fireEvent.click(screen.getByRole('cell', { name: 'owner' }));
        await press('Remove');
      } else {
        await press('Actions of owner');
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
        await settled();
      }
      expect(statuses).toEqual([200, 200, 409]);
      expect(stored[CLIENT]?.properties).toEqual(added);
      expect(notices()).toEqual([expect.stringContaining(OWN_CHANGE)]);
    },
  );
});

describe.each(SHELLS)('the options of a legend in $shell (#570, #596)', ({ show }) => {
  const options = (stored: Record<string, Fields>) => stored[LEGEND]?.legend as LegendOptions;
  /** Relationships of the concepts, before that of the specializations. */
  const relations = async () => {
    const [box] = await screen.findAllByRole<HTMLInputElement>('checkbox', {
      name: 'Relationships',
    });
    return box ?? document.createElement('input');
  };
  const rows = () =>
    screen.findByRole<HTMLInputElement>('spinbutton', { name: /^Rows per Column/ });
  const setRows = (field: HTMLInputElement, number: string) => {
    fireEvent.input(field, { target: { value: '1' } });
    fireEvent.input(field, { target: { value: number } });
    fireEvent.keyDown(field, { key: 'Enter' });
  };

  it('are both kept when two change before the read after the first, and undone one by one', async () => {
    const { stored, statuses } = storedModel();
    show(LEGEND);
    const box = await relations();
    await settled();
    // No read of the view is answered until both are stored.
    const reads = gate();
    server.use(
      http.get(`*/api/models/${MODEL}/views/${LAYERED}`, async () => {
        await reads.passed;
        return undefined;
      }),
    );
    fireEvent.click(box);
    expect((await relations()).checked).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: /^Sort/ }), { target: { value: '1' } });
    setRows(await rows(), '12');
    await waitFor(() => {
      expect(statuses).toEqual([200, 200, 200]);
    });
    const wanted = {
      ...OPTIONS,
      relations: true,
      sortMethod: 1,
      rowsPerColumn: 12,
    };
    expect(options(stored)).toEqual(wanted);
    reads.open();
    await settled();
    expect((await relations()).checked).toBe(wanted.relations);
    expect((await rows()).value).toBe('12');
    for (const left of [
      { ...wanted, rowsPerColumn: OPTIONS.rowsPerColumn },
      { ...OPTIONS, relations: true },
      OPTIONS,
    ]) {
      fireEvent.click(screen.getByRole('button', { name: /^Undo Legend/ }));
      await settled();
      expect(options(stored)).toEqual(left);
      expect((await relations()).checked).toBe(left.relations);
      expect((await rows()).value).toBe(String(left.rowsPerColumn));
    }
  });

  it('stay as they were chosen while the reads get no answer, and a number goes back to what it was', async () => {
    const { stored, statuses } = storedModel();
    const client = show(LEGEND);
    await relations();
    await settled();
    const answer = failing();
    const before = String(OPTIONS.rowsPerColumn);
    fireEvent.click(await relations());
    await settled();
    expect((await relations()).checked).toBe(true);
    setRows(await rows(), '12');
    await settled();
    expect((await rows()).value).toBe('12');
    setRows(await rows(), before);
    await settled();
    expect(statuses).toEqual([200, 200, 200]);
    expect(options(stored)).toEqual({ ...OPTIONS, relations: true });
    await answer(client);
    expect((await relations()).checked).toBe(true);
    expect((await rows()).value).toBe(before);
  });

  it('meet the conflict in controls that show them from before, also for the number that these show', async () => {
    const { stored, statuses } = storedModel();
    show(LEGEND);
    await relations();
    await settled();
    failing();
    setRows(await rows(), '12');
    await settled();
    await showAgain();
    expect((await rows()).value).toBe(String(OPTIONS.rowsPerColumn));
    fireEvent.click(await relations());
    await settled();
    expect(statuses).toEqual([200, 409]);
    expect(options(stored)).toEqual({ ...OPTIONS, rowsPerColumn: 12 });
    expect(notices()).toEqual([expect.stringContaining(OWN_CHANGE)]);
  });
});

describe('the other formats after an own edit that is not read (#596)', () => {
  it('does not take a line back by an arrow that is chosen beside the line from before', async () => {
    const { stored, statuses } = storedModel();
    WORKBENCH.show(LINE);
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    await settled();
    failing();
    const choose = async (name: string, index: string) => {
      fireEvent.change(await screen.findByRole('combobox', { name }), { target: { value: index } });
      await settled();
    };
    await choose('Line Style', '1');
    const dashed = stored[LINE]?.type;
    expect(dashed).toBeGreaterThan(0);
    await choose('Head Arrow', '1');
    expect(statuses).toEqual([200, 409]);
    expect(stored[LINE]?.type).toBe(dashed);
    // The width is one choice, of which the last one counts.
    await choose('Line Width', '3');
    await choose('Line Width', '2');
    expect(statuses).toEqual([200, 409, 200, 200]);
    expect(stored[LINE]).toMatchObject({ type: dashed, lineWidth: 2 });
  });

  it('does not take a font colour back by the font dialog, which shows the one from before', async () => {
    const { stored, statuses } = storedModel();
    WORKBENCH.show(NOTE);
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    await settled();
    failing();
    const swatch = await screen.findByLabelText<HTMLInputElement>('Choose Font Colour');
    const choose = async (colour: string) => {
      fireEvent.input(swatch, { target: { value: colour } });
      fireEvent.change(swatch);
      await settled();
    };
    await choose('#00008b');
    await choose('#8b0000');
    expect(statuses).toEqual([200, 200]);
    fireEvent.click(screen.getByRole('button', { name: 'Choose the font' }));
    const dialog = screen.getByRole('dialog', { name: 'Font' });
    fireEvent.change(within(dialog).getByLabelText('Font:'), { target: { value: 'Arial' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await settled();
    expect(statuses).toEqual([200, 200, 409]);
    expect(stored[NOTE]).toMatchObject({ fontColor: '#8b0000' });
    expect(stored[NOTE]).not.toHaveProperty('font');
  });
});
