// @vitest-environment happy-dom

// Every panel that shows what is selected, the filtered model tree, and the gallery of images keep what
// they show when a later read of them gets no answer, with what was typed, chosen, or opened there, and
// have one note about it (#596). Nothing can be changed there meanwhile, in a dialog that they opened
// neither. An answer that what one shows is gone takes its place, and a read after that with no answer
// does not bring it back. The other lists, the pickers, and the other dialogs that read for themselves
// do not follow the rule yet.
// The rule itself is held by `keptContent.test.tsx`, and what waits in the tabs of the Properties and
// the sheets of the touch shell by `keptWaits.test.tsx`.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImageGalleryDialog } from '../src/dialog/ImageGalleryDialog.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { resetShell } from '../src/shells/shell.ts';
import { ConceptDetails, FolderDetails } from '../src/touch/ObjectDetails.tsx';
import { ObjectSheet } from '../src/touch/ObjectSheet.tsx';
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
  failures,
  notes,
  pressEverything,
  readAgain,
  settled,
  usable,
} from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const VIEW = '4056';
const GROUP = '4073';
const ACTORS = 'fa63373b';
const HALF = 'Half a sentence';
const nothing = () => undefined;

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
  server.use(
    // With another model, whose images the gallery offers.
    http.get('*/api/models', () =>
      HttpResponse.json({
        items: [
          ...fixtures.models.items,
          { id: 'other', iri: '', name: 'Other', access: { role: 'reader', manage: false } },
        ],
      }),
    ),
    http.get('*/api/models/:modelId/images', () =>
      HttpResponse.json({
        items: [
          { path: 'images/a.png', bytes: 10, used: true },
          { path: 'images/b.png', bytes: 20, used: false },
        ],
      }),
    ),
    http.get('*/api/models/:modelId/property-keys', () => HttpResponse.json({ keys: [] })),
    http.get('*/api/models/:modelId/tree/:folderId/label-preview', () =>
      HttpResponse.json({ text: null }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
  resetShell();
});

/** What a test looks at in a place: something of its content, and what has to hold of it. */
interface Shown {
  readonly content: HTMLElement;
  readonly holds?: () => void;
}

interface Place {
  readonly name: string;
  readonly show: () => ReactElement;
  /** Types, chooses, or opens something in the place. */
  readonly use: () => Promise<Shown>;
  /** The reads of the place, by their path and query. */
  readonly reads: RegExp;
  /** What the place says when its content is gone. */
  readonly gone: RegExp;
  /** What can be used while it could not be read again, but for the panels of `keptWaits.test.tsx`. */
  readonly goesOn?: readonly (string | RegExp)[];
}

function Choose({ selection }: { selection: Selected }) {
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
const properties = (selection: Selected) => () => (
  <WorkbenchProvider access={OWNER} modelId={MODEL}>
    <Choose selection={selection} />
    <PropertiesPanel />
  </WorkbenchProvider>
);
const inWorkbench = (panel: ReactElement) => () => (
  <WorkbenchProvider access={OWNER} modelId={MODEL}>
    {panel}
  </WorkbenchProvider>
);
const editing = (panel: ReactElement) => () => (
  <EditingProvider modelId={MODEL} canEdit>
    {panel}
  </EditingProvider>
);

/** Types a text in a field, which keeps it with the focus. */
async function typed(name: string): Promise<Shown> {
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name });
  field.focus();
  fireEvent.input(field, { target: { value: HALF } });
  return {
    content: field,
    holds: () => {
      expect(field.value).toBe(HALF);
      expect(document.activeElement).toBe(field);
    },
  };
}
const typedIn = (name: string, tab?: string) => async () => {
  const choose = screen.queryByRole('button', { name: 'Choose' });
  if (choose !== null) {
    fireEvent.click(choose);
  }
  if (tab !== undefined) {
    fireEvent.click(await screen.findByRole('tab', { name: tab }));
  }
  return typed(name);
};
/** An option of a list, chosen by a click. */
const chosen = (name: string) => async () => {
  const option = await screen.findByRole('option', { name });
  fireEvent.click(option);
  return {
    content: option,
    holds: () => {
      expect(option.getAttribute('aria-selected')).toBe('true');
    },
  };
};

const PLACES: readonly Place[] = [
  {
    name: 'the Properties of a folder',
    show: properties({ id: ACTORS, kind: 'folder', type: 'Folder', label: 'Actors' }),
    use: typedIn('Documentation:'),
    reads: new RegExp(`/tree/${ACTORS}`),
    gone: /^The properties could not be read/,
  },
  {
    name: 'the Properties of a view',
    show: properties({
      id: VIEW,
      kind: 'view',
      type: 'ArchimateDiagramModel',
      label: 'Layered View',
    }),
    use: typedIn('Documentation:'),
    reads: new RegExp(`/views/${VIEW}$`),
    gone: /^The properties could not be read/,
  },
  {
    name: 'the Properties of a group',
    show: properties({
      id: GROUP,
      kind: 'component',
      type: 'DiagramModelGroup',
      label: 'External Business Services',
      component: { viewId: VIEW, id: GROUP },
    }),
    use: typedIn('Documentation:', 'Main'),
    reads: new RegExp(`/views/${VIEW}$`),
    gone: /^The properties could not be read/,
  },
  {
    name: 'the Properties of the figure of an element, whose view alone is not read',
    show: properties({
      id: '1337',
      kind: 'element',
      type: 'BusinessActor',
      label: 'Client',
      component: { viewId: VIEW, id: '4071' },
    }),
    use: typedIn('Documentation:', 'Main'),
    reads: new RegExp(`/views/${VIEW}$`),
    gone: /^The properties could not be read/,
  },
  {
    name: 'the Analysis of a concept, whose views alone are not read',
    show: properties({ id: '1337', kind: 'element', type: 'BusinessActor', label: 'Client' }),
    use: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
      fireEvent.click(await screen.findByRole('tab', { name: 'Analysis' }));
      return { content: await screen.findByText('Layered View') };
    },
    reads: /\/concepts\/1337\/views$/,
    gone: /^The properties could not be read/,
  },
  {
    name: 'the filtered model tree',
    show: inWorkbench(<TreePanel />),
    use: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      const field = screen.getByRole<HTMLInputElement>('searchbox');
      fireEvent.change(field, { target: { value: 'customer' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      const find = () =>
        screen
          .queryAllByRole('treeitem')
          .find((row) => row.closest('[hidden]') === null && row.title === 'Customer');
      await waitFor(() => {
        expect(find()).toBeDefined();
      });
      const content = find() ?? document.body;
      fireEvent.click(content);
      return {
        content,
        holds: () => {
          expect(content.getAttribute('aria-selected')).toBe('true');
          expect(field.value).toBe('customer');
        },
      };
    },
    reads: /\/search\?/,
    gone: /^The search failed/,
  },
  {
    name: 'the filtered model tree without a match',
    show: inWorkbench(<TreePanel />),
    use: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      const field = screen.getByRole('searchbox');
      fireEvent.change(field, { target: { value: 'nothing at all' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      return { content: await screen.findByText('Nothing matches the filter.') };
    },
    reads: /\/search\?/,
    gone: /^The search failed/,
  },
  {
    name: 'the details of a folder in the touch shell',
    show: editing(<FolderDetails modelId={MODEL} folderId={ACTORS} canEdit />),
    use: typedIn('Documentation'),
    reads: new RegExp(`/tree/${ACTORS}`),
    gone: /^The details could not be read/,
  },
  {
    name: 'the details of a view in the touch shell',
    show: editing(<ViewDetails modelId={MODEL} viewId={VIEW} canEdit />),
    use: typedIn('Documentation'),
    reads: new RegExp(`/views/${VIEW}$`),
    gone: /^The details could not be read/,
  },
  {
    name: 'the details of a group in the touch shell',
    show: editing(
      <ComponentDetails
        modelId={MODEL}
        viewId={VIEW}
        componentId={GROUP}
        canEdit
        onOpenView={nothing}
      />,
    ),
    use: typedIn('Documentation'),
    reads: new RegExp(`/views/${VIEW}$`),
    gone: /^The details could not be read/,
  },
  {
    name: 'the details of a concept in the touch shell, whose views alone are not read',
    show: editing(
      <ConceptDetails
        modelId={MODEL}
        conceptId="1337"
        canEdit
        onChoose={nothing}
        onOpenView={nothing}
      />,
    ),
    use: typedIn('Documentation'),
    reads: /\/concepts\/1337\/views$/,
    gone: /^The details could not be read/,
  },
  {
    name: 'the gallery of images',
    show: editing(
      <ImageGalleryDialog modelId={MODEL} current={null} onChoose={nothing} onCancel={nothing} />,
    ),
    use: chosen('images/b.png (not used)'),
    reads: /\/images$/,
    gone: /^The images could not be read/,
    goesOn: [/^option (Archisurance|Other)$/, 'Size:', /^option images\//, 'Cancel'],
  },
];

describe('what a place shows when a later read of it fails (#596)', () => {
  it.each(PLACES)('stays in $name', async ({ show, use, reads, gone }) => {
    const { client } = renderWithProviders(show());
    const { content, holds = nothing } = await use();
    const { textContent } = content;
    await settled();
    const kept = (note?: string) => {
      expect(content.isConnected).toBe(true);
      holds();
      expect(notes()).toEqual(note === undefined ? [] : [note]);
      expect(failures()).toEqual([]);
    };
    kept();
    const answer = failReads(reads);
    await readAgain(client);
    kept('The app-api is starting');
    await readAgain(client);
    kept('The app-api is starting');
    answer();
    await readAgain(client);
    kept();

    const found = failReads(reads, () => refused(404, 'NotFound', 'It is gone'));
    await readAgain(client);
    const instead = () => {
      // React can use the element of a message for the next one.
      expect(content.isConnected && content.textContent === textContent).toBe(false);
      expect(notes()).toEqual([]);
      expect(failures()).toEqual([expect.stringMatching(gone)]);
    };
    instead();
    found();
    failReads(reads);
    await readAgain(client);
    instead();
  });
});

describe('what can be used in a place that could not be read again (#596)', () => {
  const HELD = PLACES.flatMap(({ goesOn, ...each }) =>
    goesOn === undefined ? [] : [{ ...each, goesOn }],
  );
  it.each(HELD)('is nothing that edits in $name', async ({ show, use, reads, goesOn }) => {
    const { client } = renderWithProviders(show());
    await use();
    await settled();
    const before = usable();
    const answer = failReads(reads);
    await readAgain(client);
    // Nothing comes or goes with the note, so nothing moves.
    expect(usable().all).toEqual(before.all);
    expectUsable(goesOn);
    answer();
    await readAgain(client);
    expect(usable()).toEqual(before);

    failReads(reads);
    await readAgain(client);
    expect(await pressEverything()).toEqual([]);
  });
});

describe('a dialog that a place opened before it could not be read again (#596)', () => {
  const press = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name }));
  };
  const group = {
    show: properties({
      id: GROUP,
      kind: 'component',
      type: 'DiagramModelGroup',
      label: 'External Business Services',
      component: { viewId: VIEW, id: GROUP },
    }),
    reads: new RegExp(`/views/${VIEW}$`),
  };
  const openGroup = (tab: string, name: string) => async () => {
    await press('Choose');
    fireEvent.click(await screen.findByRole('tab', { name: tab }));
    await press(name);
  };
  const sheet = {
    show: editing(
      <ObjectSheet
        object={{ id: '1337', kind: 'element', type: 'BusinessActor', label: 'Client' }}
        made=""
        modelId={MODEL}
        canEdit
        viewOpen
        onClose={nothing}
        onGone={nothing}
        onChoose={nothing}
        onCopied={nothing}
        onAddToView={nothing}
        onOpenView={nothing}
        onViewsGone={nothing}
      />,
    ),
    reads: /\/concepts\/1337$/,
  };
  it.each([
    { ...group, open: openGroup('Appearance', 'Choose the font'), dialog: 'Font' },
    { ...group, open: openGroup('Image', 'Choose an image'), dialog: 'My Images' },
    { ...sheet, open: () => press('Generate View For…'), dialog: 'Generate View' },
  ])(
    'waits with its OK in $dialog, and can be cancelled',
    async ({ show, open, reads, dialog: name }) => {
      const { client } = renderWithProviders(show());
      await open();
      const dialog = await screen.findByRole('dialog', { name });
      await settled();
      // An image to choose, for the gallery.
      const image = within(dialog).queryByRole('option', { name: 'images/a.png' });
      if (image !== null) {
        fireEvent.click(image);
      }
      const ok = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'OK' });
      expect(ok.disabled).toBe(false);
      const answer = failReads(reads);
      await readAgain(client);
      expect(ok.disabled).toBe(true);
      expect(within(dialog).getAllByRole('alert')).toHaveLength(1);
      answer();
      await readAgain(client);
      expect(ok.disabled).toBe(false);
      expect(within(dialog).queryByRole('alert')).toBeNull();

      failReads(reads);
      await readAgain(client);
      expect(await pressEverything(dialog)).toEqual([]);
      expect(dialog.isConnected).toBe(false);
    },
  );

  it('is beside the actions of an object in the touch shell, which wait too', async () => {
    const { client } = renderWithProviders(sheet.show());
    const actions = await screen.findByRole('toolbar', { name: 'Client' });
    await settled();
    for (const reads of [sheet.reads, /\/concepts\/1337\/relations$/]) {
      const before = usable(actions);
      expect(before.now).toEqual([
        'Add to Current View',
        'Generate View For…',
        'Move To…',
        'Duplicate',
        'Delete from Model',
      ]);
      const answer = failReads(reads);
      await readAgain(client);
      expect(usable(actions)).toEqual({ all: before.all, now: [] });
      answer();
      await readAgain(client);
    }
  });
});

describe('a file that is chosen as the gallery could not be read again (#596)', () => {
  it('is not taken, and neither is an image', async () => {
    const choose = vi.fn();
    const { client } = renderWithProviders(
      editing(
        <ImageGalleryDialog modelId={MODEL} current={null} onChoose={choose} onCancel={nothing} />,
      )(),
    );
    await settled();
    failReads(/\/images$/);
    await readAgain(client);
    expect(notes()).toHaveLength(1);
    const field = document.querySelector<HTMLInputElement>('input[type="file"]');
    const press = vi.spyOn(HTMLInputElement.prototype, 'click');
    // The chooser was open as the read failed.
    Object.defineProperty(field, 'files', { value: [new File(['a'], 'a.archimate')] });
    fireEvent.change(field ?? document.body);
    fireEvent.click(screen.getByRole('option', { name: /^Open from File/ }));
    // Nor is an image, by a double click or Enter.
    const images = screen.getAllByRole('option', { name: /^images\// });
    expect(images).toHaveLength(2);
    for (const image of images) {
      fireEvent.doubleClick(image);
      fireEvent.keyDown(image, { key: 'Enter' });
    }
    await settled();
    expect([...press.mock.calls, ...choose.mock.calls]).toEqual([]);
    press.mockRestore();
  });
});

describe('the note of a dialog (#596)', () => {
  it('stands in the gallery that the Properties opened, also when the Properties have one', async () => {
    const show = properties({
      id: GROUP,
      kind: 'component',
      type: 'DiagramModelGroup',
      label: 'External Business Services',
      component: { viewId: VIEW, id: GROUP },
    });
    const { client } = renderWithProviders(show());
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Image' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose an image' }));
    const gallery = await screen.findByRole('dialog');
    await within(gallery).findByRole('option', { name: 'images/a.png' });
    failReads(new RegExp(`/images$|/views/${VIEW}$`));
    await readAgain(client);
    expect(within(gallery).getAllByRole('alert')).toHaveLength(1);
    expect(notes()).toHaveLength(2);
  });
});
