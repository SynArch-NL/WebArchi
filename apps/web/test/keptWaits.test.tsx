// @vitest-environment happy-dom

// Nothing can be changed in a panel that could not be read again, until it is (#596,
// `KeptContent.tsx`). Every tab of the classic Properties and every sheet of the touch shell is held
// here to a list of the controls that go on meanwhile: those that look, open, or search. So a new
// control that edits and does not wait fails, as does one that comes or goes with the note. And whatever
// is pressed, nothing is sent. The lists, the pickers, and the dialogs are held in `keptPlaces.test.tsx`.

import { useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ViewContent } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { panelReads } from '../src/api/panelReads.ts';
import { viewQuery } from '../src/api/queries.ts';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { KeptContent } from '../src/KeptContent.tsx';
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
import { useLayoutHeight } from './layoutHeight.ts';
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

/** Selects an object, and goes. */
function Choose({ selection }: { selection: Selected }) {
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
const classic = (id: string, kind: Selected['kind'], type: string, inView = false) => (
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
    <PropertiesPanel />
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

  it('keeps a cell with its text, which applies as another one is opened after the answer', async () => {
    const sent = writes();
    const properties = sheetOf('the Properties tab');
    const { answer } = await kept({
      ...properties,
      use: () => {
        fireEvent.doubleClick(screen.getByRole('cell', { name: 'noor' }));
        fireEvent.input(screen.getByRole('combobox', { name: 'Property value' }), {
          target: { value: 'mila' },
        });
      },
    });
    const value = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    expect(value.readOnly).toBe(true);
    fireEvent.keyDown(value, { key: 'Tab' });
    fireEvent.blur(value);
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'site' }));
    expect(screen.getByRole('combobox', { name: 'Property value' })).toHaveProperty(
      'value',
      'mila',
    );
    await answer();
    expect(sent).toEqual([]);
    expect(value.value).toBe('mila');
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'site' }));
    await settled();
    expect(sent).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Property name' })).toHaveProperty('value', 'site');
  });

  it('takes no image that is dropped on the preview, and closes the menu of a chooser', async () => {
    const sent = writes();
    await kept({
      ...sheetOf('the Image tab of a figure'),
      use: () => {
        fireEvent.click(screen.getByRole('button', { name: 'Image menu' }));
        expect(screen.getByRole('menu')).toBeTruthy();
      },
    });
    expect(screen.queryByRole('menu')).toBeNull();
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
  /** The tree filtered by a text, with Customer selected. */
  async function filtered() {
    const { client } = renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={MODEL}>
        <TreePanel />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: 'customer' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => row('Customer'));
    fireEvent.click(row('Customer'));
    await settled();
    return client;
  }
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

  it.each([
    { then: 'when it is left', leave: (field: HTMLElement) => fireEvent.blur(field) },
    {
      then: 'as another row is renamed',
      leave: () => fireEvent.keyDown(row('Customer'), { key: 'F2' }),
    },
  ])('keeps a name that is typed in a row, which applies $then after the answer', async (each) => {
    const sent = writes();
    server.use(
      http.get(`*/api/models/${MODEL}/versions`, () =>
        HttpResponse.json({
          items: [{ target: { kind: 'concept', id: '521' }, version: 'v-customer' }],
          missing: [],
        }),
      ),
    );
    const client = await filtered();
    fireEvent.keyDown(row('Customer'), { key: 'F2' });
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'New name' });
    fireEvent.input(field, { target: { value: 'Buyer' } });
    const answer = failReads(/\/search\?/);
    await readAgain(client);
    expect(field.readOnly).toBe(true);
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.blur(field);
    await settled();
    expect(sent).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('Buyer');
    answer();
    await readAgain(client);
    expect(field.readOnly).toBe(false);
    each.leave(field);
    await settled();
    expect(sent).toHaveLength(1);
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
