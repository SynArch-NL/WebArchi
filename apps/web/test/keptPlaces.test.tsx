// @vitest-environment happy-dom

// Every panel, list, and dialog that reads something of the app-api keeps what it shows when a later
// read of it gets no answer, with what was typed, chosen, or opened there, and has one note about it
// (#596). Nothing can be changed there meanwhile, in a dialog that it opened neither. An answer that
// what it shows is gone takes its place, and a read after that with no answer does not bring it back.
// The rule itself is held by `keptContent.test.tsx`, and what waits in the tabs of the Properties and
// the sheets of the touch shell by `keptWaits.test.tsx`.

import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { TemplateList } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { useState, type ComponentProps, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessDialog } from '../src/access/AccessDialog.tsx';
import { AdminUsers } from '../src/admin/AdminUsers.tsx';
import { profilesQuery, propertyKeyUsageQuery, readQuery } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { ImageGalleryDialog } from '../src/dialog/ImageGalleryDialog.tsx';
import { PropertiesManager } from '../src/dialog/PropertiesManager.tsx';
import { SpecializationsManager } from '../src/dialog/SpecializationsManager.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { ModelLibrary } from '../src/library/ModelLibrary.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { NewModelFromTemplateDialog } from '../src/templates/NewModelFromTemplateDialog.tsx';
import { TemplateManagerDialog } from '../src/templates/TemplateManagerDialog.tsx';
import { AddPicker } from '../src/touch/AddPicker.tsx';
import { Browse } from '../src/touch/Browse.tsx';
import { ModelSearch } from '../src/touch/ModelSearch.tsx';
import { MoveTo } from '../src/touch/MoveTo.tsx';
import { ConceptDetails, FolderDetails } from '../src/touch/ObjectDetails.tsx';
import { ObjectSheet } from '../src/touch/ObjectSheet.tsx';
import { TouchAdmin } from '../src/touch/TouchAdmin.tsx';
import { TouchLibrary } from '../src/touch/TouchLibrary.tsx';
import { ValidatorSheet } from '../src/touch/ValidatorSheet.tsx';
import { ComponentDetails, ViewDetails } from '../src/touch/ViewDetails.tsx';
import { ViewPicker } from '../src/touch/ViewPicker.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { TreePanel } from '../src/workbench/tree/TreePanel.tsx';
import { ValidatorPanel } from '../src/workbench/validator/ValidatorPanel.tsx';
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
  pressReadAgain,
  pressEverything,
  readAgain,
  settled,
  usable,
  waits,
} from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import { MILA_ID } from './fixtures/access.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { providerMethods } from './fixtures/sso.ts';
import { validation } from './fixtures/validation.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const VIEW = '4056';
const GROUP = '4073';
const ACTORS = 'fa63373b';
const HALF = 'Half a sentence';
const nothing = () => undefined;
const editing = (panel: ReactElement) => () => (
  <EditingProvider modelId={MODEL} canEdit>
    {panel}
  </EditingProvider>
);

/** What the Validator repairs. */
const INVALID_IDS = [
  {
    kind: 'concept',
    id: 'a b',
    type: 'BusinessActor',
    name: 'Broker',
    problem: 'WhiteSpace',
    version: 'v-a',
  },
];

const TEMPLATES: TemplateList = {
  items: ['Alpha', 'Beta'].map((name) => ({
    id: name.toLowerCase(),
    iri: `https://synarch.nl/id/model/${name.toLowerCase()}`,
    name,
    description: `The template ${name}`,
    modelName: name,
    thumbnails: [],
    access: { owner: true, manage: true },
  })),
};

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
  server.use(
    http.get('*/api/session/methods', () => HttpResponse.json(providerMethods)),
    // With a model that the user administers without a role in it.
    http.get('*/api/models', () =>
      HttpResponse.json({
        items: [
          ...fixtures.models.items,
          { id: 'other', iri: '', name: 'Other', access: { role: null, manage: true } },
        ],
      }),
    ),
    http.get('*/api/templates', () => HttpResponse.json(TEMPLATES)),
    http.get('*/api/models/:modelId/property-key-usage', () =>
      HttpResponse.json({ items: [{ key: 'owner', count: 4 }] }),
    ),
    http.get('*/api/models/:modelId/profiles', () =>
      HttpResponse.json({
        items: [
          {
            id: 'p-partner',
            name: 'Partner',
            conceptType: 'BusinessActor',
            specialization: true,
            imagePath: 'images/a.png',
            usage: 0,
            version: 'v-partner',
          },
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
    // The picker of Add… asks for every type of element, which the fixtures did not record.
    http.get('*/api/models/:modelId/search', ({ request }) => {
      const asked = new URL(request.url).searchParams;
      return asked.has('limit') && asked.has('types')
        ? HttpResponse.json(fixtures.searches['types=BusinessActor'])
        : undefined;
    }),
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

type PickerProps = Partial<ComponentProps<typeof AddPicker>>;
/** The picker of Add… in the touch shell. */
const picker = (props: PickerProps = {}) =>
  editing(
    <AddPicker
      modelId={MODEL}
      open
      client={undefined}
      viewpoint={undefined}
      profiles={[]}
      foldersRead
      inView={new Set()}
      onClose={nothing}
      onAdd={nothing}
      onCreate={() => false}
      {...props}
    />,
  );
/** The same before the folders of the model are read, which come at a press. */
function PickerBeforeFolders(props: PickerProps) {
  const [foldersRead, setFoldersRead] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFoldersRead(true);
        }}
      >
        The folders come
      </button>
      {picker({ ...props, foldersRead })()}
    </>
  );
}
const viewPicker = () => (
  <ViewPicker
    modelId={MODEL}
    open
    overView
    canEdit
    onClose={nothing}
    onChoose={nothing}
    onDetails={nothing}
    onNew={nothing}
  />
);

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
  /**
   * What the place says when its content is gone: nothing for the matches of Access..., as at a first
   * read of them that fails; `false` where nothing can be gone.
   */
  readonly gone?: RegExp | false;
  /** What can be used while it could not be read again, but for the panels of `keptWaits.test.tsx`. */
  readonly goesOn?: readonly (string | RegExp)[];
  /** The place itself, on a screen that shows other ones. */
  readonly within?: () => HTMLElement;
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
/** The libraries of a user who is signed in. */
const library = () => (
  <SessionGate>
    <ModelLibrary />
  </SessionGate>
);
const touchLibrary = () => (
  <SessionGate>
    <TouchLibrary />
  </SessionGate>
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
const chosen = (name: string, list?: string) => async () => {
  const options =
    list === undefined ? screen : within(await screen.findByRole('listbox', { name: list }));
  const option = await options.findByRole('option', { name });
  fireEvent.click(option);
  return {
    content: option,
    holds: () => {
      expect(option.getAttribute('aria-selected')).toBe('true');
    },
  };
};
const button = (name: string | RegExp) => async () => ({
  content: await screen.findByRole('button', { name }),
});
const openFolders = async (...names: readonly string[]) => {
  for (const name of names) {
    fireEvent.click(await screen.findByRole('button', { name }));
  }
};
const search = async (field: string, text: string, row: string | RegExp) => {
  const input = await screen.findByRole<HTMLInputElement>('searchbox', { name: field });
  fireEvent.change(input, { target: { value: text } });
  const content = await screen.findByRole('button', { name: row });
  return {
    content,
    holds: () => {
      expect(input.value).toBe(text);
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
    name: 'the Validator of the classic shell',
    show: inWorkbench(<ValidatorPanel />),
    use: async () => {
      const rows = await screen.findAllByRole('row', { name: /Possible duplicate/ });
      const content = rows[1] ?? document.body;
      fireEvent.click(content);
      return {
        content,
        holds: () => {
          expect(content.getAttribute('aria-selected')).toBe('true');
          expect(document.activeElement).toBe(content);
        },
      };
    },
    reads: /\/validation/,
    gone: /^The model could not be validated/,
    goesOn: [/^(?!New ID)/],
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
    // A text that is typed stays, and a 404 of the views takes only their place.
    use: async () => {
      const { holds } = await typed('Documentation');
      return { content: await screen.findByRole('button', { name: 'Layered View' }), holds };
    },
    reads: /\/concepts\/1337\/views$/,
    gone: /^The details could not be read/,
  },
  {
    name: 'the folder view of the touch shell',
    show: editing(
      <Browse modelId={MODEL} canEdit onChoose={nothing} onNew={nothing} onMoveTo={nothing} />,
    ),
    use: async () => {
      await openFolders('Business', 'Actors');
      return button(/^Client/)();
    },
    reads: /\/tree/,
    gone: /^The folder could not be read/,
    goesOn: [/^(?!New$|Drag )/],
  },
  ...[
    { which: '', reads: /\/tree/ },
    { which: ', whose top-level folders alone are not read', reads: /\/tree$/ },
    { which: ', where the place of the item alone is not read', reads: /\/tree-path\// },
    { which: ', where the open folder alone is not read', reads: /\/tree\// },
  ].map(({ which, reads }): Place => ({
    name: `Move To… of the touch shell${which}`,
    show: editing(
      <MoveTo
        modelId={MODEL}
        item={{
          id: '1337',
          kind: 'element',
          type: 'BusinessActor',
          name: 'Client',
          label: 'Client',
          text: 'Client',
        }}
        onClose={nothing}
      />,
    ),
    use: async () => {
      await openFolders('Functions');
      return button('Move to Functions')();
    },
    reads,
    gone: /^The folders could not be read/,
    goesOn: ['Dismiss', 'Cancel', 'Business', 'Functions'],
  })),
  {
    name: 'the search of the touch shell',
    show: editing(<ModelSearch modelId={MODEL} open onClose={nothing} onChoose={nothing} />),
    use: () => search('Search the model', 'customer', /^Customer(?! )/),
    reads: /\/search\?/,
    gone: /^The search failed/,
    // It opens what it found.
    goesOn: [/./],
  },
  {
    name: 'the Validator of the touch shell',
    show: editing(<ValidatorSheet modelId={MODEL} open onClose={nothing} onReveal={nothing} />),
    use: async () => {
      const buttons = await screen.findAllByRole('button', { name: 'Explanation' });
      const content = buttons[1] ?? document.body;
      fireEvent.click(content);
      return {
        content,
        holds: () => {
          expect(content.getAttribute('aria-expanded')).toBe('true');
        },
      };
    },
    reads: /\/validation/,
    gone: /^The model could not be validated/,
    goesOn: [/^(?!New ID)/],
  },
  {
    name: 'the view picker of the touch shell',
    show: viewPicker,
    use: () => search('Search the views', 'Layered', 'Layered View'),
    reads: /\/search\?/,
    gone: /^The views could not be read/,
    goesOn: ['Dismiss', 'Close', 'Search the views', 'Layered View', 'Details of Layered View'],
  },
  {
    name: 'the picker of Add… in the touch shell',
    show: picker(),
    use: () => search('Find or name an element', 'client', 'Client, Business Actor'),
    reads: /\/search\?/,
    gone: /^The elements could not be read/,
    goesOn: ['Dismiss', 'Close', 'Find or name an element', 'Layers', /All/, /^Show all types/],
  },
  {
    name: 'the model library',
    show: library,
    use: button('Access to Archisurance'),
    reads: /\/api\/models$/,
    gone: /^The models could not be read/,
    goesOn: ['Export Archisurance', /^Access to /],
    within: () => screen.getByRole('region', { name: 'Models' }),
  },
  {
    name: 'the models in the touch shell',
    show: touchLibrary,
    use: button('Actions of Archisurance'),
    reads: /\/api\/models$/,
    gone: /^The models could not be read/,
    // Its actions are in menus.
    goesOn: ['New Model', 'More', /^Actions of /],
  },
  {
    name: 'the administration of users',
    show: () => <AdminUsers />,
    use: button('Edit Mila Jansen'),
    reads: /\/api\/users\?includeDeleted/,
    gone: /^The users could not be read/,
    goesOn: ['Show deleted users', /^Identities of /],
    within: () => screen.getByRole('region', { name: 'Users' }),
  },
  {
    name: 'the administration of users in the touch shell',
    show: () => <TouchAdmin />,
    use: button('Actions of Mila Jansen'),
    reads: /\/api\/users\?includeDeleted/,
    gone: /^The users could not be read/,
    // Its actions are in menus, and the attempts are a list of their own.
    goesOn: ['More', /^Actions of /, / sub-(new|bare)/],
  },
  {
    name: 'the sign-in attempts',
    show: () => <AdminUsers />,
    use: button('Link sub-bare to a user'),
    reads: /\/oidc\/attempts/,
    gone: /^The attempts could not be read/,
    goesOn: [],
    within: () => screen.getByRole('region', { name: 'Sign-in attempts' }),
  },
  {
    name: 'the identities of a user',
    show: () => <AdminUsers />,
    use: async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Identities of Mila Jansen' }));
      return { content: await screen.findByRole('rowheader', { name: 'sub-mila' }) };
    },
    reads: /\/identities/,
    gone: /^The identities could not be read/,
    goesOn: ['Close'],
    within: () => screen.getByRole('dialog'),
  },
  {
    name: 'the models of a user that is deleted',
    show: () => <AdminUsers />,
    use: async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Mila Jansen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Delete User' });
      return { content: await within(dialog).findByRole('listitem') };
    },
    reads: new RegExp(`/users/${MILA_ID}$`),
    gone: /^The users could not be read/,
    goesOn: ['No'],
    within: () => screen.getByRole('dialog'),
  },
  {
    name: 'the access to a model',
    show: () => <AccessDialog modelId={MODEL} name="Archisurance" onClose={nothing} />,
    use: async () => ({
      content: await screen.findByRole('combobox', { name: 'Role of Mila Jansen' }),
    }),
    reads: /\/access$/,
    gone: /^The grants could not be read/,
    goesOn: ['Find a user', 'Close'],
  },
  {
    name: 'the users that Access... found',
    show: () => <AccessDialog modelId={MODEL} name="Archisurance" onClose={nothing} />,
    use: async () => {
      const field = await screen.findByRole<HTMLInputElement>('searchbox');
      fireEvent.change(field, { target: { value: 'noor' } });
      const shown = await chosen('Choose Noor de Vries')();
      return {
        content: shown.content,
        holds: () => {
          shown.holds();
          expect(field.value).toBe('noor');
          expect(
            screen.getByRole('combobox', { name: 'Give Noor de Vries the role' }),
          ).toBeTruthy();
        },
      };
    },
    reads: /\/api\/users\?query/,
    goesOn: ['Find a user', 'option Choose Noor de Vries', 'Close'],
  },
  {
    name: 'the Properties Manager',
    show: editing(<PropertiesManager modelId={MODEL} onClose={nothing} />),
    use: typedIn('New Name of owner'),
    reads: /\/property-key-usage/,
    gone: /^The properties could not be read/,
    goesOn: ['Cancel'],
  },
  {
    name: 'the Specializations Manager',
    show: editing(
      <SpecializationsManager modelId={MODEL} conceptType="BusinessActor" onClose={nothing} />,
    ),
    use: typedIn('Name of Partner'),
    reads: /\/profiles/,
    gone: /^The specializations could not be read/,
    // The menu opens, and has nothing to choose (below).
    goesOn: ['Image menu', 'Cancel'],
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
  {
    name: 'New Model From Template',
    show: () => (
      <NewModelFromTemplateDialog
        busy={false}
        onCreate={nothing}
        onOpenFile={nothing}
        onManage={nothing}
        onCancel={nothing}
      />
    ),
    use: chosen('Beta', 'Templates'),
    reads: /\/api\/templates$/,
    gone: false,
    goesOn: ['Manage...', 'option All', /^option (Alpha|Beta)$/, 'Size', 'Cancel'],
  },
  {
    name: 'Manage Templates',
    show: () => <TemplateManagerDialog onClose={nothing} />,
    use: async () => {
      await chosen('Beta')();
      return typed('Name:');
    },
    reads: /\/api\/templates$/,
    gone: false,
    goesOn: [/^option /, 'Download', 'Cancel'],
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
    await pressReadAgain();
    kept('The app-api is starting');
    answer();
    // Its own button is enough, whatever the place read (#634).
    await pressReadAgain();
    kept();
    if (gone === false) {
      return;
    }

    const found = failReads(reads, () => refused(404, 'NotFound', 'It is gone'));
    await readAgain(client);
    const instead = () => {
      // React can use the element of a message for the next one.
      expect(content.isConnected && content.textContent === textContent).toBe(false);
      expect(notes()).toEqual([]);
      expect(failures()).toEqual(gone === undefined ? [] : [expect.stringMatching(gone)]);
    };
    instead();
    found();
    failReads(reads);
    await readAgain(client);
    instead();
  });
});

describe('what can be used in a place that could not be read again (#596)', () => {
  const HELD = PLACES.flatMap(({ goesOn, within: place = () => document.body, ...each }) =>
    goesOn === undefined ? [] : [{ ...each, goesOn, place }],
  );
  it.each(HELD)('is nothing that edits in $name', async ({ show, use, reads, goesOn, place }) => {
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, invalidIds: INVALID_IDS }),
      ),
    );
    const { client } = renderWithProviders(show());
    await use();
    await settled();
    const before = usable(place());
    const answer = failReads(reads);
    await readAgain(client);
    // Nothing comes or goes with the note, so nothing moves.
    expect(usable(place()).all).toEqual(before.all);
    expectUsable(goesOn, place());
    answer();
    await readAgain(client);
    expect(usable(place())).toEqual(before);

    failReads(reads);
    await readAgain(client);
    expect(await pressEverything(place())).toEqual([]);
  });
});

describe('a dialog that a place opened before it could not be read again (#596)', () => {
  const press = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name }));
  };
  const users = {
    show: () => <AdminUsers />,
    reads: /\/api\/users\?includeDeleted/,
  };
  const attempts = { ...users, reads: /\/oidc\/attempts/ };
  const link = {
    open: async () => {
      await press('Link sub-bare to a user');
      fireEvent.change(await screen.findByRole('combobox', { name: 'User' }), {
        target: { value: MILA_ID },
      });
    },
    dialog: 'Link to User',
    ok: 'Link',
  };
  const fromAttempt = {
    open: () => press('New user from sub-bare'),
    dialog: 'New User from Attempt',
    ok: 'Create',
  };
  const deletes = { reads: /\/api\/models$/, dialog: 'Delete Model', ok: 'Yes' };
  const fromTemplate = { reads: /\/api\/models$/, dialog: 'New ArchiMate Model', ok: 'Create' };
  const specializations = {
    show: editing(
      <SpecializationsManager modelId={MODEL} conceptType="BusinessActor" onClose={nothing} />,
    ),
    reads: /\/profiles/,
  };
  const inMenu = async (menu: string, entry: string) => {
    await press(menu);
    fireEvent.click(await screen.findByRole('menuitem', { name: entry }));
  };
  const partner = async () => {
    fireEvent.click(await screen.findByRole('textbox', { name: 'Name of Partner' }));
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
  const OPENED = [
    { ...users, open: () => press('New User...'), dialog: 'New User', ok: 'Create' },
    { ...users, open: () => press('Edit Mila Jansen'), dialog: 'Edit User', ok: 'Save' },
    {
      ...users,
      open: () => press('Set the password of Mila Jansen'),
      dialog: 'Set Password',
      ok: 'Set',
    },
    { ...users, open: () => press('Delete Mila Jansen'), dialog: 'Delete User', ok: 'Yes' },
    // An attempt is given to a user, or makes one: its dialogs come from both lists.
    { ...users, ...fromAttempt },
    { ...attempts, ...fromAttempt },
    { ...users, ...link },
    { ...attempts, ...link },
    { ...attempts, ...link, show: () => <TouchAdmin /> },
    { ...deletes, show: library, open: () => press('Delete Archisurance') },
    {
      ...deletes,
      show: touchLibrary,
      open: () => inMenu('Actions of Archisurance', 'Delete Model…'),
    },
    { ...fromTemplate, show: library, open: () => press('New Model From Template...') },
    {
      ...fromTemplate,
      show: touchLibrary,
      open: () => inMenu('New Model', 'New Model From Template…'),
    },
    {
      ...fromTemplate,
      show: library,
      open: () => press('New Model From Template...'),
      reads: /\/api\/templates$/,
    },
    {
      show: library,
      open: async () => {
        await press('New Model From Template...');
        await press('Manage...');
      },
      reads: /\/api\/templates$/,
      dialog: 'Manage Templates',
      ok: 'OK',
    },
    {
      // Over the picker of the views, on the screen of the touch shell.
      show: () => {
        window.location.hash = `#/models/${MODEL}`;
        switchShell('touch');
        return <App />;
      },
      open: () => press('New View'),
      reads: /\/search\?/,
      dialog: 'New View',
      ok: 'Create',
    },
    {
      ...specializations,
      open: async () => {
        await partner();
        await press('Delete');
      },
      dialog: 'Delete',
      ok: 'Yes',
    },
    {
      ...specializations,
      open: async () => {
        await partner();
        await inMenu('Image menu', 'Choose Image...');
      },
      dialog: 'My Images',
      ok: 'OK',
    },
  ];
  const OF_PANELS = [
    { ...group, open: openGroup('Appearance', 'Choose the font'), dialog: 'Font', ok: 'OK' },
    { ...group, open: openGroup('Image', 'Choose an image'), dialog: 'My Images', ok: 'OK' },
    { ...sheet, open: () => press('Generate View For…'), dialog: 'Generate View', ok: 'OK' },
  ];
  /** Opens a dialog of a place, which can go ahead. */
  const opened = async ({ show, open, ...of }: (typeof OPENED)[number]) => {
    const { client } = renderWithProviders(show());
    await open();
    const dialog = await screen.findByRole('dialog', { name: of.dialog });
    await settled();
    // An image to choose, for the gallery.
    const image = within(dialog).queryByRole('option', { name: 'images/a.png' });
    if (image !== null) {
      fireEvent.click(image);
    }
    const ok = within(dialog).getByRole<HTMLButtonElement>('button', { name: of.ok });
    expect(ok.disabled).toBe(false);
    return { client, dialog, ok };
  };
  it.each([...OPENED, ...OF_PANELS])(
    'waits with its $ok in $dialog for $reads, and can be cancelled',
    async ({ reads, ...of }) => {
      const { client, dialog, ok } = await opened({ reads, ...of });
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

  it.each(OPENED)(
    'waits in $dialog too when the answer for $reads is that it is gone, or not for the user',
    async ({ reads, ...of }) => {
      const { client, dialog, ok } = await opened({ reads, ...of });
      for (const refusal of [
        () => refused(403, 'Forbidden', 'Not for you'),
        () => refused(404, 'NotFound', 'It is gone'),
      ]) {
        const answer = failReads(reads, refusal);
        await readAgain(client);
        expect(ok.disabled).toBe(true);
        expect(within(dialog).getAllByRole('alert')).toHaveLength(1);
        answer();
      }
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

describe('a menu that is open as its list could not be read again (#596)', () => {
  it.each([
    {
      of: 'a model',
      show: touchLibrary,
      menu: 'Actions of Archisurance',
      reads: /\/api\/models$/,
      waits: ['Delete Model…'],
    },
    {
      of: 'a model without a role',
      show: touchLibrary,
      menu: 'Actions of Other',
      reads: /\/api\/models$/,
      waits: ['Give Myself Access'],
    },
    {
      of: 'the models',
      show: touchLibrary,
      menu: 'New Model',
      reads: /\/api\/models$/,
      waits: ['New Empty Model', 'New Model From Template…', 'Import File…'],
    },
    {
      of: 'a user',
      show: () => <TouchAdmin />,
      menu: 'Actions of Mila Jansen',
      reads: /\/api\/users\?includeDeleted/,
      waits: ['Edit…', 'Set Password…', 'End Sessions', 'Delete User…'],
    },
    {
      of: 'the users',
      show: () => <TouchAdmin />,
      menu: 'More',
      reads: /\/api\/users\?includeDeleted/,
      waits: ['Clean Up Grants'],
    },
    {
      of: 'a folder',
      show: editing(
        <Browse modelId={MODEL} canEdit onChoose={nothing} onNew={nothing} onMoveTo={nothing} />,
      ),
      path: ['Business', 'Actors'],
      menu: 'New',
      reads: /\/tree/,
      waits: [/./],
    },
    {
      of: 'an element in the picker of Add…',
      show: picker(),
      menu: 'Options for Client',
      reads: /\/search\?/,
      waits: ['Add', 'Add without connections'],
    },
  ])('has the edits of $of wait', async ({ show, path = [], menu, reads, waits }) => {
    const { client } = renderWithProviders(show());
    await openFolders(...path);
    fireEvent.click(await screen.findByRole('button', { name: menu }));
    const waiting = () =>
      screen
        .getAllByRole('menuitem')
        .filter((each) => each.getAttribute('aria-disabled') === 'true')
        .map((each) => each.textContent);
    await screen.findAllByRole('menuitem');
    expect(waiting()).toEqual([]);
    failReads(reads);
    await readAgain(client);
    expect(waiting()).toEqual(
      waits.flatMap((each) =>
        typeof each === 'string'
          ? [each]
          : screen.getAllByRole('menuitem').map(({ textContent }) => textContent),
      ),
    );
  });

  it('adds and creates nothing in the picker of Add… in the touch shell', async () => {
    const [add, create] = [vi.fn(), vi.fn(() => false)];
    const { client } = renderWithProviders(picker({ onAdd: add, onCreate: create })());
    await search('Find or name an element', 'client', 'Client, Business Actor');
    const rows = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Client, Business Actor' }));
      fireEvent.click(screen.getByRole('button', { name: '"client" as Grouping' }));
    };
    const answer = failReads(/\/search\?/);
    await readAgain(client);
    rows();
    expect([...add.mock.calls, ...create.mock.calls]).toEqual([]);
    answer();
    await readAgain(client);
    rows();
    await settled();
    expect(add).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
  });

  it('creates what was asked for in that picker once its list and the folders are both read', async () => {
    const create = vi.fn(() => true);
    const { client } = renderWithProviders(<PickerBeforeFolders onCreate={create} />);
    await search('Find or name an element', 'client', 'Client, Business Actor');
    fireEvent.click(screen.getByRole('button', { name: '"client" as Grouping' }));
    const answer = failReads(/\/search\?/);
    await readAgain(client);
    expect(notes()).toHaveLength(1);
    fireEvent.click(screen.getByText('The folders come'));
    await settled();
    expect(create).not.toHaveBeenCalled();
    answer();
    await readAgain(client);
    expect(create).toHaveBeenCalledOnce();
  });

  it('has the image of a specialization wait', async () => {
    const { client } = renderWithProviders(
      editing(
        <SpecializationsManager modelId={MODEL} conceptType="BusinessActor" onClose={nothing} />,
      )(),
    );
    fireEvent.click(await screen.findByRole('textbox', { name: 'Name of Partner' }));
    const entries = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Image menu' }));
      const waits = screen
        .getAllByRole('menuitem')
        .map((each) => each.getAttribute('aria-disabled') === 'true');
      fireEvent.pointerDown(document.body);
      return waits;
    };
    expect(entries()).toEqual([false, false]);
    failReads(/\/profiles/);
    await readAgain(client);
    expect(entries()).toEqual([true, true]);
    fireEvent.doubleClick(screen.getByRole('img', { name: 'Preview' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});

describe('a file that is chosen as a place could not be read again (#596)', () => {
  const [choose, open, create] = [vi.fn(), vi.fn(), vi.fn()];
  it.each([
    { of: 'the library', show: library, reads: /\/api\/models$/ },
    { of: 'the library of the touch shell', show: touchLibrary, reads: /\/models$/ },
    {
      of: 'Manage Templates',
      show: () => <TemplateManagerDialog onClose={nothing} />,
      reads: /\/templates$/,
    },
    {
      of: 'New Model From Template',
      show: () => (
        <NewModelFromTemplateDialog
          busy={false}
          onCreate={create}
          onOpenFile={open}
          onManage={nothing}
          onCancel={nothing}
        />
      ),
      reads: /\/templates$/,
    },
    {
      of: 'the gallery',
      show: editing(
        <ImageGalleryDialog modelId={MODEL} current={null} onChoose={choose} onCancel={nothing} />,
      ),
      reads: /\/images$/,
    },
  ])('is not taken in $of', async ({ show, reads }) => {
    const { client } = renderWithProviders(show());
    await settled();
    failReads(reads);
    await readAgain(client);
    expect(notes()).toHaveLength(1);
    const written = vi.fn();
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'GET') {
        written(request.url);
      }
    });
    const field = document.querySelector<HTMLInputElement>('input[type="file"]');
    const press = vi.spyOn(HTMLInputElement.prototype, 'click');
    // The chooser was open as the read failed.
    Object.defineProperty(field, 'files', { value: [new File(['a'], 'a.archimate')] });
    fireEvent.change(field ?? document.body);
    for (const option of screen.queryAllByRole('option', { name: /^Open from File/ })) {
      fireEvent.click(option);
    }
    // Nor is an image or a template of a gallery, by a double click or Enter.
    for (const option of screen.queryAllByRole('option', { name: /^(images\/|Alpha$|Beta$)/ })) {
      fireEvent.doubleClick(option);
      fireEvent.keyDown(option, { key: 'Enter' });
    }
    await settled();
    server.events.removeAllListeners();
    expect([press, written, choose, open, create].flatMap((each) => each.mock.calls)).toEqual([]);
    press.mockRestore();
  });

  it('is no image of a list that is gone, which the gallery shows no more', async () => {
    const { client } = renderWithProviders(
      editing(
        <ImageGalleryDialog modelId={MODEL} current={null} onChoose={choose} onCancel={nothing} />,
      )(),
    );
    fireEvent.click(await screen.findByRole('option', { name: 'images/b.png (not used)' }));
    const buttons = ['Delete', 'OK'].map((name) =>
      screen.getByRole<HTMLButtonElement>('button', { name }),
    );
    expect(buttons.map(({ disabled }) => disabled)).toEqual([false, false]);
    failReads(/\/images$/, () => refused(404, 'NotFound', 'It is gone'));
    await readAgain(client);
    expect(screen.getByRole('alert').textContent).toMatch(/^The images could not be read/);
    expect(buttons.map(({ disabled }) => disabled)).toEqual([true, true]);
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Enter' });
    expect(choose).not.toHaveBeenCalled();
  });
});

describe('the pages of a list that could not be read again (#596)', () => {
  const page = (offset: number, kind: 'element' | 'view') => ({
    matches: [`${kind} ${String(offset)}`].map((label) => ({
      id: label,
      kind,
      type: kind === 'view' ? 'ArchimateDiagramModel' : 'BusinessActor',
      name: label,
      label,
      text: label,
      path: [],
    })),
    folders: [],
    total: 3,
  });
  it.each([
    {
      of: 'the picker of Add…',
      show: picker(),
      edit: 'element 0, Business Actor',
      more: /^More matches/,
    },
    { of: 'the view picker', show: viewPicker, edit: 'New View', more: /^More views/ },
  ])('are not taken for read by the next one in $of', async ({ show, edit, more }) => {
    const asked: string[] = [];
    server.use(
      http.get('*/api/models/:modelId/search', ({ request }) => {
        const query = new URL(request.url).searchParams;
        const offset = query.get('offset') ?? '0';
        asked.push(offset);
        return HttpResponse.json(page(Number(offset), query.has('views') ? 'view' : 'element'));
      }),
    );
    const { client } = renderWithProviders(show());
    const next = await screen.findByRole<HTMLButtonElement>('button', { name: more });
    const edits = screen.getByRole('button', { name: edit });
    const wait = () => [waits(edits), next.disabled];
    expect(wait()).toEqual([false, false]);
    const answer = failReads(/\/search\?/);
    await readAgain(client);
    expect(notes()).toEqual(['The app-api is starting']);
    expect(wait()).toEqual([true, true]);
    fireEvent.click(next);
    await settled();
    expect(notes()).toHaveLength(1);
    expect(asked).toEqual(['0']);
    answer();
    await readAgain(client);
    expect(notes()).toEqual([]);
    expect(wait()).toEqual([false, false]);

    // A failure of the next page alone says nothing of the pages before it.
    const answerNext = failReads(/offset=/);
    fireEvent.click(next);
    await settled();
    const onlyNext = () => {
      expect(failures()).toEqual([expect.stringMatching(more)]);
      expect(notes()).toEqual([]);
    };
    onlyNext();
    expect(wait()).toEqual([false, false]);
    // Nor does it as these are read again.
    const held = gate();
    server.use(
      http.get('*/api/models/:modelId/search', async () => {
        await held.passed;
        return undefined;
      }),
    );
    const again = act(() => client.refetchQueries({ type: 'active' }));
    await waitFor(() => {
      expect(wait()).toEqual([false, true]);
    });
    onlyNext();
    held.open();
    await again;
    await settled();
    expect(failures()).toEqual([]);
    answerNext();
    fireEvent.click(next);
    await settled();
    expect(asked).toEqual(['0', '0', '0', '1']);
    expect(failures()).toEqual([]);
  });
});

describe('a manager whose table is gone (#596)', () => {
  it.each([
    {
      name: 'the Properties Manager',
      show: editing(<PropertiesManager modelId={MODEL} onClose={nothing} />),
      field: 'New Name of owner',
      reads: /\/property-key-usage/,
    },
    {
      name: 'the Specializations Manager',
      show: editing(
        <SpecializationsManager modelId={MODEL} conceptType="BusinessActor" onClose={nothing} />,
      ),
      field: 'Name of Partner',
      reads: /\/profiles/,
    },
  ])('has nothing to apply in $name', async ({ show, field, reads }) => {
    const { client } = renderWithProviders(show());
    await typed(field);
    const ok = screen.getByRole<HTMLButtonElement>('button', { name: 'OK' });
    expect(ok.disabled).toBe(false);
    failReads(reads, () => refused(404, 'NotFound', 'It is gone'));
    await readAgain(client);
    expect(screen.queryByRole('table')).toBeNull();
    expect(ok.disabled).toBe(true);
  });
});

describe('a dialog that reads for itself (#596)', () => {
  it('goes on while the list that it was opened from could not be read again', async () => {
    const { client } = renderWithProviders(<AdminUsers />);
    fireEvent.click(await screen.findByRole('button', { name: 'Identities of Mila Jansen' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('button', { name: 'Unlink sub-mila' });
    failReads(/\/api\/users\?includeDeleted/);
    await readAgain(client);
    expect(notes()).toHaveLength(1);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expectUsable(['Unlink sub-mila', 'Close'], dialog);
  });
});

describe('the note of a dialog (#596)', () => {
  it('stands once in Access..., below all of it, when both of its reads fail', async () => {
    const { client } = renderWithProviders(
      <AccessDialog modelId={MODEL} name="Archisurance" onClose={nothing} />,
    );
    const field = await screen.findByRole('searchbox');
    fireEvent.change(field, { target: { value: 'noor' } });
    await screen.findByRole('option', { name: 'Choose Noor de Vries' });
    failReads(/\/access$|\/api\/users\?query/);
    await readAgain(client);
    expect(notes()).toEqual(['The app-api is starting']);
    const note = screen.getByRole('alert');
    expect(field.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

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

describe('a manager that opens while its read fails (#596)', () => {
  function Opens({ children }: { children: ReactElement }) {
    const [open, setOpen] = useState(false);
    return (
      <EditingProvider modelId={MODEL} canEdit>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
        >
          Open
        </button>
        {open ? children : null}
      </EditingProvider>
    );
  }
  it.each([
    {
      name: 'the Properties Manager',
      read: async (client: QueryClient) => {
        await readQuery(client, propertyKeyUsageQuery(MODEL));
      },
      dialog: <PropertiesManager modelId={MODEL} onClose={nothing} />,
      reads: /\/property-key-usage/,
      field: 'New Name of owner',
      says: 'The properties could not be read.',
    },
    {
      name: 'the Specializations Manager',
      read: async (client: QueryClient) => {
        await readQuery(client, profilesQuery(MODEL));
      },
      dialog: (
        <SpecializationsManager modelId={MODEL} conceptType="BusinessActor" onClose={nothing} />
      ),
      reads: /\/profiles/,
      field: 'Name of Partner',
      says: 'The specializations could not be read.',
    },
  ])(
    'does not start $name from what was read before',
    async ({ read, dialog, reads, field, says }) => {
      const { client } = renderWithProviders(<Opens>{dialog}</Opens>);
      await act(() => read(client));
      const answer = failReads(reads);
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      await settled();
      expect(failures()).toEqual([says]);
      expect(notes()).toEqual([]);
      expect(screen.queryByRole('textbox')).toBeNull();
      answer();
      await readAgain(client);
      expect(screen.getByRole('textbox', { name: field })).toBeTruthy();
      expect(failures()).toEqual([]);
    },
  );
});

describe("the issues of the touch shell's Validator (#596)", () => {
  it('stay while it validates again, as those of the classic one do', async () => {
    const { client } = renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit>
        <ValidatorSheet modelId={MODEL} open onClose={nothing} onReveal={nothing} />
      </EditingProvider>,
    );
    const [issue] = await screen.findAllByRole('button', { name: 'Explanation' });
    failReads(/\/validation/);
    await readAgain(client);
    const held = gate();
    server.use(
      http.get('*/api/models/:modelId/validation', async () => {
        await held.passed;
        return HttpResponse.json(validation);
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await screen.findByText('Validating the model…');
    expect(issue?.isConnected).toBe(true);
    expect(notes()).toEqual(['The app-api is starting']);
    held.open();
    await settled();
    expect(screen.queryByText('Validating the model…')).toBeNull();
    expect(issue?.isConnected).toBe(true);
    expect(notes()).toEqual([]);
  });
});

describe("the IDs to repair in the touch shell's Validator (#596)", () => {
  it('wait while the model is validated again, as their list is from before', async () => {
    const held = gate();
    let validations = 0;
    server.use(
      http.get('*/api/models/:modelId/validation', async () => {
        validations += 1;
        if (validations > 1) {
          await held.passed;
        }
        return HttpResponse.json({ ...validation, invalidIds: INVALID_IDS });
      }),
    );
    renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit>
        <ValidatorSheet modelId={MODEL} open onClose={nothing} onReveal={nothing} />
      </EditingProvider>,
    );
    const repair = await screen.findByRole<HTMLButtonElement>('button', { name: /^New ID for/ });
    expect(repair.disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await screen.findByText('Validating the model…');
    expect(repair.isConnected).toBe(true);
    expect(repair.disabled).toBe(true);
    held.open();
    await settled();
    expect(repair.disabled).toBe(false);
  });
});
