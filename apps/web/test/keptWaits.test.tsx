// @vitest-environment happy-dom

// Nothing can be changed in a panel that could not be read again, until it is (#596,
// `KeptContent.tsx`). Every tab of the classic Properties and every sheet of the touch shell is held
// here to a list of the controls that go on meanwhile: those that look, open, or search. So a new
// control that edits and does not wait fails, as does one that comes or goes with the note. And whatever
// is pressed, nothing is sent. The lists, the pickers, and the dialogs are held in `keptPlaces.test.tsx`.
// What becomes of what is typed as the read fails is held here for a cell of the classic table and for a
// rename in the filtered model tree, and in `leaving.test.tsx` for the fields.

import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Operation, OperationRequest, ViewContent } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { panelReads } from '../src/api/panelReads.ts';
import { queryKeys, viewQuery } from '../src/api/queries.ts';
import { EditingProvider, useEditingActions } from '../src/editing/EditingContext.tsx';
import { Notices } from '../src/editing/EditingControls.tsx';
import { KeptContent } from '../src/KeptContent.tsx';
import { Place } from '../src/model/leaving.ts';
import { Browse } from '../src/touch/Browse.tsx';
import { ConceptDetails, FolderDetails, ModelDetails } from '../src/touch/ObjectDetails.tsx';
import { StyleDetails } from '../src/touch/StyleFields.tsx';
import { ComponentDetails, ViewDetails } from '../src/touch/ViewDetails.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { TreePanel } from '../src/workbench/tree/TreePanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import {
  expectUsable,
  failReads,
  notes,
  pressEverything,
  readAgain,
  settled,
  usable,
} from './failingReads.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { dropped, notices } from './notices.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const VIEW = '4056';
const CONCEPT = 'a-concept';
const ACTORS = 'fa63373b';
const nothing = () => undefined;

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  const bounds = { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 };
  const properties = [
    { key: 'owner', value: 'noor' },
    { key: 'site', value: 'https://example.org' },
    { key: 'team', value: 'north' },
  ];
  server.use(
    // The model with a default colour of its own.
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({
        ...fixtures.model,
        appearance: { ...fixtures.model.appearance, fillColours: { Resource: '#123456' } },
      }),
    ),
    // A concept with the fields of every class.
    http.get(`*/api/models/${MODEL}/concepts/${CONCEPT}`, () =>
      HttpResponse.json({
        ...fixtures.concepts['1337'],
        id: CONCEPT,
        properties,
        accessType: 'Write',
        directed: false,
        strength: '+',
        junctionType: 'And',
      }),
    ),
    http.get(`*/api/models/${MODEL}/concepts/${CONCEPT}/relations`, () =>
      HttpResponse.json(fixtures.relations['1337']),
    ),
    http.get(`*/api/models/${MODEL}/concepts/${CONCEPT}/views`, () =>
      HttpResponse.json(fixtures.conceptViews['1337']),
    ),
    // The Layered View with an object of each kind that has no concept.
    http.get(`*/api/models/${MODEL}/views/${VIEW}`, () => {
      const content = JSON.parse(JSON.stringify(fixtures.views[VIEW])) as ViewContent;
      const { children } = content.view as unknown as { children: object[] };
      children.push(
        {
          id: 'a-legend',
          eClass: 'DiagramModelNote',
          bounds,
          features: [{ eClass: 'Feature', name: 'legend', value: 'display=13,rows=10,offset=5' }],
        },
        { id: 'a-note', eClass: 'DiagramModelNote', bounds, content: 'A note', properties },
        {
          id: 'an-image',
          eClass: 'DiagramModelImage',
          bounds,
          imagePath: 'images/a.png',
          sourceConnections: [
            {
              id: 'a-line',
              eClass: 'DiagramModelConnection',
              source: 'an-image',
              target: 'a-note',
            },
          ],
        },
      );
      const versions = Object.fromEntries(
        ['a-legend', 'a-note', 'an-image', 'a-line'].map((id) => [id, `v-${id}`]),
      );
      return HttpResponse.json({ ...content, versions: { ...content.versions, ...versions } });
    }),
    http.get('*/api/models/:modelId/property-keys', () => HttpResponse.json({ keys: ['owner'] })),
    http.get('*/api/models/:modelId/images', () =>
      HttpResponse.json({ items: [{ path: 'images/a.png', bytes: 10, used: true }] }),
    ),
    ...['views/:viewId', 'tree/:folderId'].map((of) =>
      http.get(`*/api/models/:modelId/${of}/label-preview`, () =>
        HttpResponse.json({ text: null }),
      ),
    ),
  );
});
afterEach(cleanup);

/** Selects an object, or several, and goes. */
function Choose({ selection }: { selection: Selected | readonly Selected[] }) {
  const { select, selected } = useWorkbench();
  return selected === undefined ? (
    <button
      type="button"
      onClick={() => {
        select(selection);
      }}
    >
      Choose
    </button>
  ) : null;
}
/** Makes an edit of an object that no panel here shows. */
function Elsewhere() {
  const { run } = useEditingActions();
  return (
    <button
      type="button"
      onClick={() => {
        const target = { kind: 'concept', id: '528' } as const;
        void run('Rename', { type: 'rename', target, name: 'Bank', expected: 'v' });
      }}
    >
      Edit elsewhere
    </button>
  );
}
const classic = (
  id: string,
  kind: Selected['kind'],
  type: string,
  inView = false,
  beside: ReactElement | null = null,
) => (
  <WorkbenchProvider access={OWNER} modelId={MODEL}>
    <Choose
      selection={{
        id,
        kind,
        type,
        label: id,
        ...(inView ? { component: { viewId: VIEW, id: kind === 'component' ? id : '4071' } } : {}),
      }}
    />
    {beside}
    <PropertiesPanel />
    <Notices />
  </WorkbenchProvider>
);
const touch = (panel: ReactElement) => (
  <EditingProvider modelId={MODEL} canEdit>
    {panel}
  </EditingProvider>
);
/** The Style tab of the details sheet, as `DetailsSheet.tsx` shows it. */
function Style({ id }: { id: string }) {
  const content = useQuery(viewQuery(MODEL, VIEW));
  return content.data === undefined ? null : (
    <KeptContent unanswered={panelReads(content).unanswered}>
      <StyleDetails modelId={MODEL} content={content.data} ids={[id]} />
    </KeptContent>
  );
}
const component = (componentId: string) =>
  touch(
    <ComponentDetails
      modelId={MODEL}
      viewId={VIEW}
      componentId={componentId}
      canEdit
      onOpenView={nothing}
    />,
  );

interface Sheet {
  readonly name: string;
  readonly show: () => ReactElement;
  /** The tab of the classic panel that is opened, if it is not the first. */
  readonly tab?: string;
  /** What the user does in it before the read fails. */
  readonly use?: () => void;
  /** The controls that go on, besides links. */
  readonly goesOn: readonly (string | RegExp)[];
}

const relation = () => classic(CONCEPT, 'relationship', 'AccessRelationship');
const figure = () => classic('1337', 'element', 'BusinessActor', true);
const model = () => classic(MODEL, 'model', 'ArchimateModel');
const OF_CONCEPT = ['Main', 'Properties', 'Analysis'];
const OF_FIGURE = [...OF_CONCEPT, 'Appearance', 'Label', 'Figure', 'Image'];
const OF_COMPONENT = ['Main', 'Properties', 'Appearance'];
const OF_MODEL = ['Main', 'Properties', 'ARM', 'Colours', 'Figures'];
const [RELATION, IN_VIEW] = ['Assignment relation (Client - Insurant)', 'Layered View'];
/** The managers read for themselves; the hint of a type is a part of the web. */
const OF_SHEET = ['Preview', 'Manage...', /About this type$/];

const SHEETS: readonly Sheet[] = [
  {
    name: 'the Main tab of a concept',
    show: relation,
    goesOn: [...OF_CONCEPT, 'Preview', 'Open Specializations Manager...'],
  },
  {
    name: 'the Properties tab',
    show: relation,
    tab: 'Properties',
    use: () => {
      fireEvent.click(screen.getByRole('cell', { name: 'noor' }));
    },
    goesOn: [...OF_CONCEPT, 'Manage...'],
  },
  {
    name: 'the Analysis tab',
    show: relation,
    tab: 'Analysis',
    goesOn: [...OF_CONCEPT, RELATION, IN_VIEW],
  },
  ...[{ goesOn: ['Preview'] }, { tab: 'Label', goesOn: [] }].map(({ goesOn, ...tab }) => ({
    name: `the ${tab.tab ?? 'Main'} tab of a folder`,
    show: () => classic(ACTORS, 'folder', 'Folder'),
    ...tab,
    goesOn: ['Main', 'Properties', 'Label', ...goesOn],
  })),
  ...[{ goesOn: ['Preview'] }, { tab: 'Appearance', goesOn: [] }].map(({ goesOn, ...tab }) => ({
    name: `the ${tab.tab ?? 'Main'} tab of a view`,
    show: () => classic(VIEW, 'view', 'ArchimateDiagramModel'),
    ...tab,
    goesOn: ['Main', 'Properties', 'Appearance', ...goesOn],
  })),
  ...[
    { id: '4073', type: 'DiagramModelGroup' },
    { id: 'a-note', type: 'DiagramModelNote' },
  ].map(({ id, type }) => ({
    name: `the Main tab of a ${type}`,
    show: () => classic(id, 'component', type, true),
    goesOn: [...OF_COMPONENT, 'Label', 'Image', 'Preview'],
  })),
  {
    name: 'the Main tab of an image',
    show: () => classic('an-image', 'component', 'DiagramModelImage', true),
    goesOn: [...OF_COMPONENT, 'Preview'],
  },
  {
    name: 'the Legend tab',
    show: () => classic('a-legend', 'component', 'DiagramModelNote', true),
    goesOn: ['Legend', 'Properties', 'Appearance'],
  },
  ...['Appearance', 'Label', 'Figure', 'Image'].map((tab) => ({
    name: `the ${tab} tab of a figure`,
    show: figure,
    tab,
    goesOn: OF_FIGURE,
  })),
  {
    name: 'the Appearance tab of a connection',
    show: () => classic('a-line', 'component', 'DiagramModelConnection', true),
    tab: 'Appearance',
    goesOn: [...OF_COMPONENT, 'Label'],
  },
  { name: 'the Main tab of the model', show: model, goesOn: [...OF_MODEL, 'Preview'] },
  { name: 'the ARM tab of the model', show: model, tab: 'ARM', goesOn: OF_MODEL },
  {
    name: 'the Colours tab of the model',
    show: model,
    tab: 'Colours',
    use: () => {
      fireEvent.click(screen.getByRole('option', { name: 'Resource *' }));
    },
    // The groups open, and an item can be chosen; its colour cannot.
    goesOn: [...OF_MODEL, / elements$/, 'Diagram objects', /^option /],
  },
  { name: 'the Figures tab of the model', show: model, tab: 'Figures', goesOn: OF_MODEL },
  {
    name: 'the details of a concept',
    show: () =>
      touch(
        <ConceptDetails
          modelId={MODEL}
          conceptId={CONCEPT}
          canEdit
          onChoose={nothing}
          onOpenView={nothing}
        />,
      ),
    goesOn: [...OF_SHEET, 'Open Specializations Manager...', RELATION, IN_VIEW],
  },
  {
    name: 'the details of a folder',
    show: () => touch(<FolderDetails modelId={MODEL} folderId={ACTORS} canEdit />),
    goesOn: OF_SHEET,
  },
  {
    name: 'the details of a view',
    show: () => touch(<ViewDetails modelId={MODEL} viewId={VIEW} canEdit />),
    goesOn: OF_SHEET,
  },
  {
    name: 'the details of the model',
    show: () => touch(<ModelDetails modelId={MODEL} canEdit />),
    use: () => {
      fireEvent.click(screen.getByRole('button', { name: /Strategy elements$/ }));
    },
    goesOn: [...OF_SHEET, / elements$/, /Diagram objects$/],
  },
  { name: 'the details of a group', show: () => component('4073'), goesOn: OF_SHEET },
  { name: 'the details of a note', show: () => component('a-note'), goesOn: OF_SHEET.slice(1) },
  { name: 'the details of an image', show: () => component('an-image'), goesOn: OF_SHEET },
  { name: 'the details of a legend', show: () => component('a-legend'), goesOn: OF_SHEET.slice(1) },
  ...['4071', 'a-line', 'an-image'].map((id) => ({
    name: `the style of ${id}`,
    show: () => touch(<Style id={id} />),
    goesOn: [],
  })),
];

/** Shows a sheet as the user left it, and has its reads fail. */
async function kept({ show, tab, use }: Sheet) {
  const { client } = renderWithProviders(show());
  const choose = screen.queryByRole('button', { name: 'Choose' });
  if (choose !== null) {
    fireEvent.click(choose);
  }
  await settled();
  if (tab !== undefined) {
    fireEvent.click(await screen.findByRole('tab', { name: tab }));
    await settled();
  }
  use?.();
  const before = usable();
  const answer = failReads(/./);
  await readAgain(client);
  expect(notes()).toEqual(['The app-api is starting']);
  return {
    before,
    client,
    answer: async () => {
      answer();
      await readAgain(client);
      expect(notes()).toEqual([]);
    },
  };
}

describe('what can be used in a panel that could not be read again (#596)', () => {
  it.each(SHEETS)('is nothing that edits in $name, until it is read again', async (sheet) => {
    const { before, answer } = await kept(sheet);
    // Nothing comes or goes with the note, so nothing moves.
    expect(usable().all).toEqual(before.all);
    expectUsable(sheet.goesOn);
    await answer();
    expect(usable()).toEqual(before);
  });

  it.each(SHEETS)('sends nothing in $name, whatever is pressed', async (sheet) => {
    await kept(sheet);
    expect(await pressEverything()).toEqual([]);
  });
});

/** What a drag carries, as a browser keeps it. */
function carries(files: readonly File[] = []) {
  const data = new Map<string, string>();
  return {
    types: files.length === 0 ? ['application/x-webarchi-properties'] : ['Files'],
    files,
    setData: (format: string, value: string) => data.set(format, value),
    getData: (format: string) => data.get(format) ?? '',
  };
}
const shownMenu = () => {
  const items = screen.getAllByRole('menuitem');
  const waiting = items.filter((each) => each.getAttribute('aria-disabled') === 'true');
  return {
    waits: waiting.map((each) => each.textContent),
    goesOn: items.filter((each) => !waiting.includes(each)).map((each) => each.textContent),
  };
};
const sheetOf = (name: string): Sheet => {
  const found = SHEETS.find((each) => each.name === name);
  if (found === undefined) {
    throw new Error(`No sheet ${name}`);
  }
  return found;
};
/** Answers every edit as made, and keeps it. */
function operations() {
  const sent: Operation[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
    }),
  );
  return sent;
}
const colourPicker = () => {
  const found = document.querySelector<HTMLInputElement>('input[type="color"]');
  if (found === null) {
    throw new Error('No colour picker');
  }
  return found;
};
/** Makes an edit elsewhere, which is answered once the test says so. */
function editElsewhere() {
  const { passed, open } = gate();
  server.use(
    http.post('*/api/models/:modelId/operations', () => passed.then(() => undefined), {
      once: true,
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit elsewhere' }));
  return open;
}
/** Keeps what is written while the test runs. */
function writes() {
  const sent: string[] = [];
  const keep = ({ request }: { request: Request }) => {
    if (request.method !== 'GET') {
      sent.push(request.url);
    }
  };
  server.events.on('request:start', keep);
  return sent;
}

describe('what has no control of its own in a panel that could not be read again (#596)', () => {
  afterEach(() => {
    server.events.removeAllListeners();
  });

  it('adds, removes, and moves no property', async () => {
    const sent = writes();
    const dataTransfer = carries();
    const properties = sheetOf('the Properties tab');
    for (const name of ['New', 'Remove']) {
      const { answer } = await kept({
        ...properties,
        use: () => {
          properties.use?.();
          fireEvent.contextMenu(screen.getByRole('table'));
        },
      });
      // The menu that was open as the read failed does nothing.
      fireEvent.click(screen.getByRole('menuitem', { name }));
      await answer();
      cleanup();
    }
    const { answer } = await kept({
      ...properties,
      use: () => {
        fireEvent.dragStart(screen.getByRole('row', { name: /noor/ }), { dataTransfer });
      },
    });
    fireEvent.drop(screen.getByRole('row', { name: /site/ }), { dataTransfer });
    // Below the rows, a double click adds a property.
    fireEvent.doubleClick(screen.getByRole('table').parentElement ?? document.body);
    fireEvent.keyDown(screen.getByRole('row', { name: /noor/ }), { key: 'Enter' });
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'noor' }));
    await settled();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(sent).toEqual([]);
    await answer();
    cleanup();

    await kept(properties);
    fireEvent.contextMenu(screen.getByRole('table'));
    expect(shownMenu()).toEqual({
      waits: ['New', 'New Multiple...', 'Remove'],
      goesOn: ['Manage...'],
    });
  });

  /** What the concept has as its properties from now on, at a version. */
  const propertiesNow = (version: string, ...rows: readonly (readonly [string, string])[]) => {
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${CONCEPT}`, () =>
        HttpResponse.json({
          ...fixtures.concepts['1337'],
          id: CONCEPT,
          version,
          properties: rows.map(([key, value]) => ({ key, value })),
        }),
      ),
    );
  };
  /** Types `mila` over the value of the owner as the read fails, and leaves the cell. */
  async function leftCell() {
    const sent = operations();
    propertiesNow('v1', ['site', 'x'], ['owner', 'noor']);
    const { answer } = await kept({
      ...sheetOf('the Properties tab'),
      show: () => classic(CONCEPT, 'relationship', 'AccessRelationship', false, <Elsewhere />),
      use: () => {
        fireEvent.doubleClick(screen.getByRole('cell', { name: 'noor' }));
        const cell = screen.getByRole('combobox', { name: 'Property value' });
        fireEvent.input(cell, { target: { value: 'mila' } });
      },
    });
    const cell = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    expect(cell.readOnly).toBe(true);
    fireEvent.keyDown(cell, { key: 'Tab' });
    fireEvent.blur(cell);
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'site' }));
    expect(cell.isConnected).toBe(true);
    expect(cell.value).toBe('mila');
    expect(sent).toEqual([]);
    return { sent, cell, answer };
  }
  const applied = { type: 'setProperty', index: 1, value: 'mila', expected: 'v1' };

  it.each([
    { name: 'New', then: { type: 'addProperty' } },
    { name: 'Remove', then: { type: 'removeProperty', index: 0 } },
  ])('applies a cell that was left with the answer, so before $name', async ({ name, then }) => {
    const { sent, cell, answer } = await leftCell();
    await answer();
    expect(cell.isConnected).toBe(false);
    expect(sent).toMatchObject([applied]);
    propertiesNow('v2', ['site', 'x'], ['owner', 'mila']);
    fireEvent.click(screen.getByRole('row', { name: /site/ }));
    fireEvent.click(screen.getByRole('button', { name }));
    await settled();
    expect(sent).toMatchObject([applied, then]);
    expect(notices()).toEqual([]);
  });

  it('applies a cell that was left to its property, when the one before that is gone by the answer (#623)', async () => {
    const { sent, cell, answer } = await leftCell();
    propertiesNow('v2', ['owner', 'noor']);
    await answer();
    expect(cell.isConnected).toBe(false);
    // Its place at the version that it was typed on: the app-api takes it as a conflict by now.
    expect(sent).toMatchObject([applied]);
    expect(notices()).toEqual([]);
  });

  it.each([
    { what: 'has another value', rows: [['site', 'x'] as const, ['owner', 'theirs'] as const] },
    { what: 'is another property', rows: [['site', 'x'] as const, ['team', 'noor'] as const] },
    { what: 'is gone', rows: [['site', 'x'] as const] },
  ])('drops a cell that was left when its row $what by the answer', async ({ rows }) => {
    const { sent, cell, answer } = await leftCell();
    propertiesNow('v2', ...rows);
    await answer();
    expect(cell.isConnected).toBe(false);
    expect(notices()).toEqual([dropped('Property value "mila"')]);
    expect(sent).toEqual([]);
  });

  it('ends a cell at once in which nothing is typed, also one that shows empty for several values', async () => {
    const sent = operations();
    const selection = ['1337', CONCEPT].map((id) => ({
      id,
      kind: 'element' as const,
      type: 'BusinessActor',
      label: id,
    }));
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/1337`, () =>
        HttpResponse.json({
          ...fixtures.concepts['1337'],
          properties: [{ key: 'owner', value: 'mila' }],
        }),
      ),
    );
    await kept({
      name: '',
      goesOn: [],
      show: () => (
        <WorkbenchProvider access={OWNER} modelId={MODEL}>
          <Choose selection={selection} />
          <PropertiesPanel />
          <Notices />
        </WorkbenchProvider>
      ),
      tab: 'Properties',
      use: () => {
        fireEvent.doubleClick(screen.getByRole('cell', { name: '(multiple values)' }));
      },
    });
    const cell = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    expect(cell.value).toBe('');
    fireEvent.blur(cell);
    await settled();
    expect(cell.isConnected).toBe(false);
    expect(sent).toEqual([]);
    expect(notices()).toEqual([]);
  });

  it.each([
    { tab: 'Image', menu: 'Image menu' },
    { tab: 'Appearance', menu: 'Fill Colour menu' },
  ])('closes the $menu for good, which takes the focus no more', async ({ tab, menu }) => {
    const { answer } = await kept({
      ...sheetOf(`the ${tab} tab of a figure`),
      use: () => {
        fireEvent.click(screen.getByRole('button', { name: menu }));
        expect(screen.getByRole('menu')).toBeTruthy();
      },
    });
    expect(screen.queryByRole('menu')).toBeNull();
    const elsewhere = screen.getByRole('tab', { name: tab });
    elsewhere.focus();
    await answer();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: menu }).getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(elsewhere);
  });

  it('waits with a cell that was left for an edit elsewhere, in which it can be typed on', async () => {
    for (const typedOn of [false, true]) {
      const { sent, cell, answer } = await leftCell();
      const open = editElsewhere();
      await answer();
      expect(cell.readOnly).toBe(false);
      if (typedOn) {
        fireEvent.input(cell, { target: { value: 'milan' } });
      }
      open();
      await settled();
      expect(sent).toMatchObject([{ type: 'rename' }, ...(typedOn ? [] : [applied])]);
      expect(cell.isConnected).toBe(typedOn);
      cleanup();
    }
  });

  it.each([
    {
      goes: 'another cell',
      go: () => fireEvent.doubleClick(screen.getByRole('cell', { name: 'site' })),
      opens: 'Property name',
    },
    {
      goes: 'the name of its row',
      go: () => fireEvent.keyDown(screen.getByRole('row', { name: /owner/ }), { key: 'Enter' }),
      opens: 'Property name',
    },
    {
      goes: 'the same cell, beside its field',
      go: () => {
        const field = screen.getByRole('combobox', { name: 'Property value' });
        fireEvent.doubleClick(field.parentElement ?? field);
        expect(field).toHaveProperty('value', 'noor');
      },
      opens: 'Property value',
    },
    {
      goes: 'New',
      go: () => fireEvent.click(screen.getByRole('button', { name: 'New' })),
      then: { type: 'addProperty', expected: 'v1' },
    },
    {
      goes: 'New Multiple...',
      go: () => {
        fireEvent.click(screen.getByRole('button', { name: 'New Multiple...' }));
        expect(screen.queryByRole('combobox')).toBeNull();
      },
    },
    {
      goes: 'Sort',
      go: () => fireEvent.click(screen.getByRole('button', { name: 'Name' })),
      then: { type: 'sortProperties', expected: 'v1' },
    },
    {
      goes: 'Remove',
      go: () => {
        fireEvent.click(screen.getByRole('row', { name: /site/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      },
      then: { type: 'removeProperty', index: 0, expected: 'v1' },
    },
  ])(
    'applies a cell that was left as the user goes to $goes while an edit elsewhere is under way',
    async ({ go, opens, then }) => {
      const { sent, answer } = await leftCell();
      const open = editElsewhere();
      await answer();
      go();
      if (opens !== undefined) {
        expect(screen.getByRole('combobox', { name: opens }).isConnected).toBe(true);
      }
      open();
      await settled();
      expect(sent).toMatchObject([
        { type: 'rename' },
        applied,
        ...(then === undefined ? [] : [then]),
      ]);
      expect(sent).toHaveLength(then === undefined ? 2 : 3);
      expect(notices()).toEqual([]);
    },
  );

  it('goes on with a cell in which a word is chosen by a double click', async () => {
    const { cell, answer } = await leftCell();
    await answer();
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'noor' }));
    const again = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    fireEvent.input(again, { target: { value: 'noor and mila' } });
    fireEvent.doubleClick(again);
    expect(again.value).toBe('noor and mila');
    expect(cell.isConnected).toBe(false);
  });

  it.each([
    { by: 'its own colour, which is as it was', next: 'Value Stream', theirs: undefined },
    { by: 'its own colour, which is another', next: 'Value Stream', theirs: '#00ff00' },
    { by: 'its own colour, and not that of the next', next: 'Resource *', theirs: undefined },
  ])(
    'judges a default colour that was left by $by, as the user chooses $next',
    async ({ next, theirs }) => {
      const { answer } = await kept({
        ...sheetOf('the Colours tab of the model'),
        show: () => classic(MODEL, 'model', 'ArchimateModel', false, <Elsewhere />),
        use: () => {
          fireEvent.click(screen.getByRole('option', { name: 'Capability' }));
          fireEvent.input(colourPicker(), { target: { value: '#ff0000' } });
        },
      });
      const sent = operations();
      fireEvent.change(colourPicker());
      const open = editElsewhere();
      if (theirs !== undefined) {
        const appearance = { ...fixtures.model.appearance, fillColours: { Capability: theirs } };
        server.use(
          http.get(`*/api/models/${MODEL}`, () =>
            HttpResponse.json({ ...fixtures.model, version: 'v-theirs', appearance }),
          ),
        );
      }
      await answer();
      fireEvent.click(screen.getByRole('option', { name: next }));
      open();
      await settled();
      const colour = {
        type: 'setAppearanceDefaults',
        defaults: { fillColours: { Capability: '#ff0000' } },
      };
      expect(sent).toMatchObject([{ type: 'rename' }, ...(theirs === undefined ? [colour] : [])]);
      expect(notices()).toEqual(theirs === undefined ? [] : [dropped('Capability "#ff0000"')]);
    },
  );

  it('keeps the sheet of the model waiting while another edit is answered, which has the model read again', async () => {
    const lastChange = { by: 'a-user', at: '2026-12-28T10:00:00.000Z', operation: 'rename' };
    const { client } = await kept({
      ...sheetOf('the Main tab of the model'),
      show: () => classic(MODEL, 'model', 'ArchimateModel', false, <Elsewhere />),
    });
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    expect(name.readOnly).toBe(true);
    // The list of the models, whose last read failed too, and which no screen shows.
    const failed = { status: 'error', error: new Error('The app-api is starting') } as const;
    client.setQueryData(queryKeys.models, { items: [{ id: MODEL }, { id: 'another' }] });
    client.getQueryCache().find({ queryKey: queryKeys.models })?.setState(failed);
    // The next read of the model is still under way as the edit shows.
    const { passed, open } = gate();
    server.use(
      http.get(`*/api/models/${MODEL}`, () => passed.then(() => refused(503, 'Unavailable', 'No'))),
      http.post('*/api/models/:modelId/operations', () =>
        HttpResponse.json({ ...recorded.renameResult, versions: [], lastChange }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit elsewhere' }));
    await waitFor(() => {
      expect(client.getQueryState(queryKeys.model(MODEL))?.fetchStatus).toBe('fetching');
    });
    expect(notes()).toHaveLength(1);
    expect(name.readOnly).toBe(true);
    // It has the last change, and is read when it shows again.
    expect(client.getQueryState(queryKeys.models)).toMatchObject({
      ...failed,
      data: { items: [{ id: MODEL, lastChange }, { id: 'another' }] },
      isInvalidated: true,
      fetchStatus: 'idle',
    });
    open();
    await settled();
    expect(name.readOnly).toBe(true);
  });

  it('goes on as soon as the part of the panel that could not be read is left', async () => {
    const { client } = renderWithProviders(figure());
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Analysis' }));
    await settled();
    failReads(/\/relations$/);
    await readAgain(client);
    expect(notes()).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Main' }));
    await settled();
    expect(notes()).toEqual([]);
    expect(screen.getByRole('textbox', { name: 'Name:' })).toHaveProperty('readOnly', false);
  });

  it('takes no image that is dropped on the preview', async () => {
    const sent = writes();
    await kept(sheetOf('the Image tab of a figure'));
    const dataTransfer = carries([new File(['a'], 'a.png', { type: 'image/png' })]);
    const preview = screen.getByTestId('image-preview');
    fireEvent.drop(preview, { dataTransfer });
    fireEvent.doubleClick(preview);
    await settled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('has the edits of a property in the touch shell wait in its open menu', async () => {
    await kept({
      ...sheetOf('the details of a concept'),
      use: () => {
        fireEvent.click(screen.getByRole('button', { name: 'Actions of site' }));
        expect(shownMenu().waits).toEqual([]);
      },
    });
    expect(shownMenu()).toEqual({ waits: ['Move Up', 'Move Down', 'Remove'], goesOn: [] });
  });
});

describe('a model tree that is filtered and could not be read again (#596)', () => {
  const row = (name: string) => {
    const found = screen
      .getAllByRole('treeitem')
      .find((each) => each.closest('[hidden]') === null && each.title === name);
    if (found === undefined) {
      throw new Error(`No row ${name}`);
    }
    return found;
  };
  const versionsKnown = () => {
    const known = [
      { target: { kind: 'concept', id: '521' }, version: 'v-customer', name: 'Customer' },
      { target: { kind: 'model' }, version: 'v-model', name: 'Archisurance' },
    ];
    server.use(
      http.get(`*/api/models/${MODEL}/versions`, () =>
        HttpResponse.json({ items: known, missing: [] }),
      ),
    );
  };
  /** The tree filtered by a text, with Customer selected. */
  async function filtered() {
    versionsKnown();
    const { client } = renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={MODEL}>
        <Elsewhere />
        <TreePanel />
        <Notices />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    filterBy('customer');
    await waitFor(() => row('Customer'));
    fireEvent.click(row('Customer'));
    await settled();
    return client;
  }
  const filterBy = (value: string) => {
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: 'Enter' });
  };
  const EDITS = [
    'CutCtrl+X',
    'PasteCtrl+V',
    'DeleteDelete',
    'DuplicateCtrl+D',
    'Rename...F2',
    'Generate View For...Ctrl+G',
  ];

  it('edits nothing that it shows, by its menu, its keys, or a drag', async () => {
    const sent = writes();
    const client = await filtered();
    fireEvent.contextMenu(row('Customer'));
    expect(shownMenu().waits).toEqual(['PasteCtrl+V']);
    failReads(/\/search\?/);
    await readAgain(client);
    expect(notes()).toEqual(['The app-api is starting']);
    // The menu that was open does nothing.
    fireEvent.click(screen.getByRole('menuitem', { name: /^Rename/ }));
    expect(screen.queryByRole('textbox', { name: 'New name' })).toBeNull();

    fireEvent.contextMenu(row('Customer'));
    expect(shownMenu().waits).toEqual(EDITS);
    expect(shownMenu().goesOn).toContain('Properties Manager');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    for (const key of ['F2', 'Delete']) {
      fireEvent.keyDown(row('Customer'), { key });
    }
    for (const key of ['d', 'g', 'x']) {
      fireEvent.keyDown(row('Customer'), { key, ctrlKey: true });
    }
    expect(fireEvent.dragStart(row('Customer'), { dataTransfer: carries() })).toBe(false);
    await settled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'New name' })).toBeNull();
    expect(sent).toEqual([]);
  });

  it('creates and moves nothing by New ▸ and Paste', async () => {
    const sent = operations();
    const client = await filtered();
    fireEvent.keyDown(row('Customer'), { key: 'x', ctrlKey: true });
    fireEvent.click(row('Functions'));
    await settled();
    const openNew = () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /^New/ }));
      return screen.getByRole('menuitem', { name: 'Folder' });
    };
    fireEvent.contextMenu(row('Functions'));
    expect(shownMenu().goesOn).toContain('PasteCtrl+V');
    const folder = openNew();
    const answer = failReads(/\/search\?/);
    await readAgain(client);
    // The menu that was open creates nothing, and the keys move nothing.
    fireEvent.click(folder);
    fireEvent.keyDown(row('Functions'), { key: 'v', ctrlKey: true });
    fireEvent.contextMenu(row('Functions'));
    expect(shownMenu().waits).toContain('PasteCtrl+V');
    expect(openNew().getAttribute('aria-disabled')).toBe('true');
    fireEvent.pointerDown(document.body);
    await settled();
    expect(sent).toEqual([]);
    answer();
    await readAgain(client);
    fireEvent.keyDown(row('Functions'), { key: 'v', ctrlKey: true });
    await settled();
    expect(sent).toHaveLength(1);
  });

  /** Types a name for Customer as the search fails, and leaves it as `leave` does. */
  async function leftRename(
    leave: (field: HTMLElement) => void = (field) => fireEvent.blur(field),
  ) {
    const sent = operations();
    const client = await filtered();
    fireEvent.keyDown(row('Customer'), { key: 'F2' });
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'New name' });
    fireEvent.input(field, { target: { value: 'Buyer' } });
    const answer = failReads(/\/search\?/);
    await readAgain(client);
    expect(field.readOnly).toBe(true);
    leave(field);
    await settled();
    expect(sent).toEqual([]);
    expect(field.value).toBe('Buyer');
    return {
      sent,
      field,
      answer: async () => {
        answer();
        await readAgain(client);
      },
    };
  }
  const NAMED = { type: 'rename', name: 'Buyer', expected: 'v-customer' };
  const told = [dropped('New name "Buyer"')];
  /** What the search answers from now on: Customer by a name, or not at all. */
  const customerNow = (name?: string) => {
    const found = fixtures.searches['text=customer'];
    const matches = (found?.matches ?? []).flatMap((each) =>
      each.id !== '521' ? [each] : name === undefined ? [] : [{ ...each, name, text: name }],
    );
    server.use(
      http.get(`*/api/models/${MODEL}/search`, () => HttpResponse.json({ ...found, matches })),
    );
  };

  it.each([
    { by: 'a blur', leave: undefined },
    { by: 'Enter', leave: (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Enter' }) },
  ])('applies a name that was left by $by with the answer, once', async ({ leave }) => {
    const { sent, field, answer } = await leftRename(leave);
    await answer();
    expect(field.isConnected).toBe(false);
    expect(sent).toMatchObject([NAMED]);
    filterBy('');
    await settled();
    expect(sent).toHaveLength(1);
    expect(notices()).toEqual([]);
  });

  it('applies a name, like a field, as the user goes to another address', async () => {
    const sent = operations();
    const at = (address: string) => (
      <Place at={address}>
        {address === '' ? (
          <WorkbenchProvider access={OWNER} modelId={MODEL}>
            <TreePanel />
          </WorkbenchProvider>
        ) : null}
      </Place>
    );
    const { client, rerender } = renderWithProviders(at(''));
    await waitFor(() => row('Views'));
    versionsKnown();
    fireEvent.click(row('Archisurance'));
    fireEvent.keyDown(row('Archisurance'), { key: 'F2' });
    fireEvent.input(screen.getByRole('textbox', { name: 'New name' }), {
      target: { value: 'Buyer' },
    });
    rerender(<QueryClientProvider client={client}>{at('#/')}</QueryClientProvider>);
    await settled();
    expect(sent).toMatchObject([{ type: 'rename', name: 'Buyer' }]);
  });

  it('ends a rename at once in which nothing is typed', async () => {
    const client = await filtered();
    fireEvent.keyDown(row('Customer'), { key: 'F2' });
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'New name' });
    failReads(/\/search\?/);
    await readAgain(client);
    expect(field.readOnly).toBe(true);
    fireEvent.blur(field);
    expect(field.isConnected).toBe(false);
    expect(notices()).toEqual([]);
  });

  it('goes on with a name that was not left, which applies when it is', async () => {
    const { sent, field, answer } = await leftRename(nothing);
    await answer();
    expect(field.isConnected).toBe(true);
    expect(field.readOnly).toBe(false);
    expect(sent).toEqual([]);
    fireEvent.blur(field);
    await settled();
    expect(sent).toMatchObject([NAMED]);
  });

  const renameAnother = (name: string) => {
    fireEvent.click(row(name));
    fireEvent.keyDown(row(name), { key: 'F2' });
    expect(screen.getByRole('textbox', { name: 'New name' })).toHaveProperty('value', name);
  };

  it('drops a name whose row is not in the answer, as another row is renamed', async () => {
    const { sent, field, answer } = await leftRename(nothing);
    customerNow();
    await answer();
    expect(field.isConnected).toBe(false);
    expect(notices()).toEqual([]);
    renameAnother('Customer File');
    await settled();
    expect(sent).toEqual([]);
    expect(notices()).toEqual(told);
  });

  it('applies a name that was left as another row is renamed, while an edit elsewhere is under way', async () => {
    const { sent, answer } = await leftRename();
    const open = editElsewhere();
    await answer();
    renameAnother('Customer File');
    open();
    await settled();
    expect(sent).toMatchObject([{ name: 'Bank' }, NAMED]);
    expect(sent).toHaveLength(2);
    expect(notices()).toEqual([]);
  });

  it('goes on with a name that was left and is typed on, while an edit elsewhere is under way', async () => {
    const { sent, field, answer } = await leftRename();
    const open = editElsewhere();
    await answer();
    fireEvent.input(field, { target: { value: 'Buyers' } });
    open();
    await settled();
    expect(sent).toMatchObject([{ name: 'Bank' }]);
    expect(field.isConnected).toBe(true);
  });

  it.each([{ now: 'Client' }, { now: undefined }])(
    'drops a name that was left when its row is $now by the answer',
    async ({ now }) => {
      const { sent, field, answer } = await leftRename();
      customerNow(now);
      await answer();
      expect(field.isConnected).toBe(false);
      expect(notices()).toEqual(told);
      expect(sent).toEqual([]);
    },
  );

  it.each([
    {
      on: 'clears the filter',
      go: () => {
        filterBy('');
      },
    },
    {
      on: 'filters by another text',
      go: () => {
        filterBy('client');
      },
    },
  ])('drops a name as the user $on before the answer', async ({ go }) => {
    const { sent, field } = await leftRename();
    go();
    await settled();
    expect(field.isConnected).toBe(false);
    expect(notices()).toEqual(told);
    expect(sent).toEqual([]);
  });

  /** What the search answers from now on: as many views, `View 0` and on, the first by another name. */
  function viewsFound(count: number, first = 'View 0') {
    const matches = Array.from({ length: count }, (_each, at) => {
      const id = `View ${String(at)}`;
      const name = at === 0 ? first : id;
      return { id, kind: 'view', type: 'SketchModel', name, label: name, text: name, path: [] };
    });
    server.use(
      http.get(`*/api/models/${MODEL}/search`, () =>
        HttpResponse.json({ total: count, matches, folders: [] }),
      ),
    );
  }

  /** The tree filtered to as many views. */
  async function views(count: number) {
    viewsFound(count);
    const versions = [{ target: { kind: 'view', id: 'View 0' }, version: 'v0', name: 'View 0' }];
    server.use(
      http.get(`*/api/models/${MODEL}/versions`, () =>
        HttpResponse.json({ items: versions, missing: [] }),
      ),
    );
    const { client } = renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={MODEL}>
        <TreePanel />
        <Notices />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    filterBy('view');
    await waitFor(() => row('View 99'));
    return client;
  }

  it.each([
    { and: 'applies', now: 'View 0', stands: true },
    { and: 'is dropped after a newer name', now: 'Purchaser', stands: false },
  ])('a name whose row was scrolled out of sight $and, as another row is renamed', async (each) => {
    const sent = operations();
    const client = await views(400);
    fireEvent.click(row('View 0'));
    fireEvent.keyDown(row('View 0'), { key: 'F2' });
    const field = screen.getByRole('textbox', { name: 'New name' });
    fireEvent.input(field, { target: { value: 'Buyer' } });
    const box = field.closest('[role="tree"]')?.parentElement ?? document.body;
    box.scrollTop = 4000;
    fireEvent.scroll(box);
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    viewsFound(400, each.now);
    await readAgain(client);
    renameAnother('View 300');
    await settled();
    expect(sent).toMatchObject(
      each.stands ? [{ type: 'rename', name: 'Buyer', expected: 'v0' }] : [],
    );
    expect(notices()).toEqual(each.stands ? [] : told);
  });

  it('opens a hundred views that were asked for, as that edits nothing', async () => {
    const client = await views(100);
    fireEvent.click(row('View 0'));
    fireEvent.click(row('View 99'), { shiftKey: true });
    fireEvent.keyDown(row('View 99'), { key: 'Enter' });
    const yes = await screen.findByRole<HTMLButtonElement>('button', { name: 'Yes' });
    failReads(/\/search\?/);
    await readAgain(client);
    // The note is the tree's alone.
    expect(notes()).toHaveLength(1);
    expect(yes.disabled).toBe(false);
    fireEvent.click(yes);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the folder view of the touch shell that could not be read again (#596)', () => {
  it('ends a drag that is under way without a move, and moves nothing by a menu', async () => {
    const sent = writes();
    const moved = vi.fn();
    const { client } = renderWithProviders(
      touch(<Browse modelId={MODEL} canEdit onChoose={nothing} onNew={nothing} onMoveTo={moved} />),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Business' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Actors' }));
    const drag = await screen.findByRole('button', { name: 'Drag Client' });
    fireEvent.pointerDown(drag, { pointerId: 1, clientX: 5, clientY: 5 });
    const label = () => document.querySelector('[class*="dragGhost"]');
    expect(label()).not.toBeNull();
    failReads(/\/tree/);
    await readAgain(client);
    expect(label()).toBeNull();
    fireEvent.pointerDown(drag, { pointerId: 2 });
    expect(label()).toBeNull();
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Client' }));
    expect(shownMenu().waits).toEqual(['Move To…']);
    expect(sent).toEqual([]);
    expect(moved).not.toHaveBeenCalled();
  });
});
