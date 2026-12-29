// @vitest-environment happy-dom

// What a list shows before it was read, or when it could not be (#562, `UntilRead.tsx`): that, and not that
// there is nothing, with the button that has it read again. New Multiple... has it in both shells, and so
// has every other list that showed nothing for a read that failed. What stays when a later read fails is
// held by `keptContent.test.tsx`.

import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessDialog } from '../src/access/AccessDialog.tsx';
import { AdminUsers } from '../src/admin/AdminUsers.tsx';
import { queryKeys } from '../src/api/queries.ts';
import { ImageGalleryDialog } from '../src/dialog/ImageGalleryDialog.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { resetShell } from '../src/shells/shell.ts';
import { SaveAsTemplateDialog } from '../src/templates/SaveAsTemplateDialog.tsx';
import { TemplateManagerDialog } from '../src/templates/TemplateManagerDialog.tsx';
import { ModelSearch } from '../src/touch/ModelSearch.tsx';
import { ConceptDetails } from '../src/touch/ObjectDetails.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { TreePanel } from '../src/workbench/tree/TreePanel.tsx';
import { useWorkbench, WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import {
  againButtons,
  expectUsable,
  failReads,
  NO_ANSWERS,
  notes,
  pressReadAgain,
  readAgain,
  returnToWindow,
  settled,
} from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { providerMethods } from './fixtures/sso.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const CLIENT = '1337';
const STARTING = 'The app-api is starting';
const KEYS = /\/property-keys$/;
const nothing = () => undefined;

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
  server.use(
    http.get('*/api/models/:modelId/property-keys', () =>
      HttpResponse.json({ keys: ['owner', 'priority'] }),
    ),
    http.get('*/api/session/methods', () => HttpResponse.json(providerMethods)),
    http.get('*/api/models/:modelId/images', () => HttpResponse.json({ items: [] })),
    http.get('*/api/models', () =>
      HttpResponse.json({
        items: [
          ...fixtures.models.items,
          { id: 'other', iri: '', name: 'Other', access: { role: 'owner', manage: true } },
        ],
      }),
    ),
    http.get('*/api/templates', () =>
      HttpResponse.json({
        items: [
          {
            id: 'alpha',
            iri: 'https://synarch.nl/id/model/alpha',
            name: 'Alpha',
            description: '',
            modelName: 'Alpha',
            thumbnails: [],
            access: { owner: true, manage: true },
          },
        ],
      }),
    ),
  );
});
afterEach(() => {
  act(() => {
    onlineManager.setOnline(true);
  });
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
  resetShell();
});

const editing = (part: ReactElement) => (
  <EditingProvider modelId={MODEL} canEdit>
    {part}
  </EditingProvider>
);
function ChooseClient() {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select({ id: CLIENT, kind: 'element', type: 'BusinessActor', label: 'Client' });
      }}
    >
      Choose
    </button>
  );
}
const inWorkbench = (part: ReactElement) => (
  <WorkbenchProvider access={OWNER} modelId={MODEL}>
    {part}
  </WorkbenchProvider>
);
const classicProperties = () =>
  inWorkbench(
    <>
      <ChooseClient />
      <PropertiesPanel />
    </>,
  );
const touchDetails = () =>
  editing(
    <ConceptDetails
      modelId={MODEL}
      conceptId={CLIENT}
      canEdit
      onChoose={nothing}
      onOpenView={nothing}
    />,
  );

/** Client in the properties of each shell, whose New Multiple... is there. */
const SHELLS = [
  {
    shell: 'the workbench',
    show: async () => {
      const shown = renderWithProviders(classicProperties());
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
      fireEvent.click(await screen.findByRole('tab', { name: 'Properties' }));
      return shown;
    },
  },
  {
    shell: 'the touch shell',
    show: () => Promise.resolve(renderWithProviders(touchDetails())),
  },
];
const openMultiple = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'New Multiple...' }));
  return screen.findByRole('dialog', { name: 'Add Multiple Properties' });
};
const NONE = 'The model has no properties yet.';
const READING = 'Reading the properties…';
const alerts = (within_: HTMLElement = document.body) =>
  within(within_)
    .queryAllByRole('alert')
    .map((each) => each.textContent);

describe.each(SHELLS)('New Multiple... in $shell without the property keys (#562)', ({ show }) => {
  it.each(NO_ANSWERS)(
    'says that they could not be read, and not that the model has none, after $answer',
    async ({ fails, message }) => {
      failReads(KEYS, fails);
      await show();
      const dialog = await openMultiple();
      await settled();
      expect(alerts(dialog)).toEqual([
        expect.stringMatching(/^The properties of the model could not be read: ./),
      ]);
      expect(alerts(dialog)[0]?.replace(/^.*? read: /, '')).toMatch(message);
      expect(within(dialog).queryByText(NONE)).toBeNull();
      expect(within(dialog).queryByText(READING)).toBeNull();
      // Nothing to choose, so nothing to add.
      expectUsable(['Cancel'], dialog);
      expect(againButtons()).toHaveLength(1);
      expect(notes()).toEqual([]);
    },
  );

  it('has them read again by its button, and adds what is chosen of them', async () => {
    const sent: OperationRequest['operation'][] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        sent.push(operation);
        return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
      }),
    );
    const answer = failReads(KEYS);
    await show();
    const dialog = await openMultiple();
    await settled();
    await pressReadAgain();
    expect(alerts(dialog)).toEqual([`The properties of the model could not be read: ${STARTING}`]);
    answer();
    await pressReadAgain();
    expect(alerts(dialog)).toEqual([]);
    expect(againButtons()).toEqual([]);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'owner' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Selected' }));
    await settled();
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).toContain('"owner"');
  });

  it('keeps what it says while they are read again, once for two presses, and the focus of the keys', async () => {
    const answer = failReads(KEYS);
    await show();
    const dialog = await openMultiple();
    await settled();
    answer();
    const held = gate();
    let reads = 0;
    server.use(
      http.get('*/api/models/:modelId/property-keys', async () => {
        reads += 1;
        await held.passed;
        return HttpResponse.json({ keys: ['owner'] });
      }),
    );
    const again = within(dialog).getByRole('button', { name: 'Read Again' });
    act(() => {
      again.focus();
    });
    fireEvent.click(again);
    await vi.waitFor(() => {
      expect(reads).toBe(1);
      expect(again.textContent).toBe('Reading…');
    });
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(alerts(dialog)).toEqual([`The properties of the model could not be read: ${STARTING}`]);
    expect(within(dialog).queryByText(READING)).toBeNull();
    fireEvent.click(again);
    held.open();
    await settled();
    expect(reads).toBe(1);
    expect(within(dialog).getByRole('checkbox', { name: 'owner' })).toBeTruthy();
    // The button is gone, and the keys go on from its place, not from the top of the page.
    expect(again.isConnected).toBe(false);
    expect(document.activeElement).toBe(
      within(dialog).getByRole('group', { name: 'This has been read again.' }),
    );
  });

  it('says that they are being read, and that the model has none only once that is known', async () => {
    const held = gate();
    server.use(
      http.get('*/api/models/:modelId/property-keys', async () => {
        await held.passed;
        return HttpResponse.json({ keys: [] });
      }),
    );
    await show();
    const dialog = await openMultiple();
    expect(within(dialog).getByRole('status').textContent).toBe(READING);
    expect(within(dialog).queryByText(NONE)).toBeNull();
    expectUsable(['Cancel'], dialog);
    held.open();
    await settled();
    expect(within(dialog).getByText(NONE)).toBeTruthy();
    expect(within(dialog).queryByRole('status')).toBeNull();
    expect(alerts(dialog)).toEqual([]);
  });

  it('says that the browser is offline, without a button, and has them once it is back', async () => {
    const answer = failReads(KEYS);
    await show();
    const dialog = await openMultiple();
    await settled();
    act(() => {
      onlineManager.setOnline(false);
    });
    expect(alerts(dialog)).toEqual([
      'The properties of the model could not be read: The browser is offline.',
    ]);
    expect(againButtons()).toEqual([]);
    answer();
    act(() => {
      onlineManager.setOnline(true);
    });
    await settled();
    expect(alerts(dialog)).toEqual([]);
    expect(within(dialog).getByRole('checkbox', { name: 'priority' })).toBeTruthy();
  });
});

describe('a list that could not be read (#562)', () => {
  const option = (name: string) => () => screen.queryByRole('option', { name });
  const PLACES = [
    {
      name: 'Manage Templates',
      show: () => <TemplateManagerDialog onClose={nothing} />,
      reads: /\/api\/templates$/,
      reading: 'Loading the templates…',
      failed: `The templates could not be read: ${STARTING}`,
      listed: option('Alpha'),
      // A file that is added goes into the list that was read.
      waits: 'Add Template...',
    },
    {
      name: 'Save As Template',
      show: () => <SaveAsTemplateDialog modelId={MODEL} onClose={nothing} />,
      reads: /\/tree$/,
      reading: 'Reading the views…',
      failed: `The views could not be read: ${STARTING}`,
      listed: option('Layered View'),
      waits: 'Save',
    },
    {
      name: 'the models of the gallery of images',
      show: () =>
        editing(
          <ImageGalleryDialog
            modelId={MODEL}
            current={null}
            onChoose={nothing}
            onCancel={nothing}
          />,
        ),
      reads: /\/api\/models$/,
      reading: 'Reading the models…',
      failed: `The models could not be read: ${STARTING}`,
      listed: option('Other'),
    },
    {
      name: 'the users that Access... finds',
      show: () => <AccessDialog modelId={MODEL} name="Archisurance" onClose={nothing} />,
      open: async () => {
        fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'noor' } });
      },
      reads: /\/api\/users\?query/,
      reading: 'Reading the users…',
      failed: `The users could not be read: ${STARTING}`,
      listed: option('Choose Noor de Vries'),
    },
    {
      name: 'the users of Link to User',
      show: () => <AdminUsers />,
      open: async () => {
        fireEvent.click(await screen.findByRole('button', { name: 'Link sub-bare to a user' }));
      },
      reads: /\/api\/users\?includeDeleted/,
      reading: 'Reading the users…',
      failed: `The users could not be read: ${STARTING}`,
      listed: option('Mila Jansen (mila@example.org)'),
      waits: 'Link',
      dialog: 'Link to User',
    },
  ];
  it.each(PLACES)(
    'is told, and read again by its button, in $name',
    async ({ show, open, reads, failed, listed, waits, dialog }) => {
      const answer = failReads(reads);
      renderWithProviders(show());
      await open?.();
      await settled();
      const place = () =>
        dialog === undefined ? document.body : screen.getByRole('dialog', { name: dialog });
      const button = () =>
        waits === undefined
          ? undefined
          : within(place()).getByRole<HTMLButtonElement>('button', { name: waits });
      expect(alerts(place())).toEqual([failed]);
      expect(listed()).toBeNull();
      expect(button()?.disabled ?? true).toBe(true);
      answer();
      await pressReadAgain();
      expect(alerts(place())).toEqual([]);
      expect(listed()).not.toBeNull();
      expect(button()?.disabled ?? false).toBe(false);
    },
  );

  it.each(PLACES)(
    'says that it is being read in $name',
    async ({ show, open, reads, reading, listed, dialog }) => {
      const held = gate();
      server.use(
        http.get('*/api/*', async ({ request }) => {
          const { pathname, search } = new URL(request.url);
          if (reads.test(`${pathname}${search}`)) {
            await held.passed;
          }
          return undefined;
        }),
        http.get('*/api/models/:modelId/tree', async () => {
          await held.passed;
          return undefined;
        }),
      );
      renderWithProviders(show());
      await open?.();
      const place =
        dialog === undefined ? document.body : await screen.findByRole('dialog', { name: dialog });
      expect(await within(place).findByText(reading, { selector: 'p' })).toBeTruthy();
      expect(listed()).toBeNull();
      held.open();
      await settled();
      expect(within(place).queryByText(reading, { selector: 'p' })).toBeNull();
      expect(listed()).not.toBeNull();
    },
  );
});

describe('an Enter at the place of a button Read Again that went (#562)', () => {
  it.each([
    { after: 'the other models could not be read', reads: /\/api\/models$/, later: false },
    { after: 'the images could not be read again (#634)', reads: /\/images$/, later: true },
  ])('is not the OK of the gallery of images, after $after', async ({ reads, later }) => {
    server.use(
      http.get('*/api/models/:modelId/images', () =>
        HttpResponse.json({ items: [{ path: 'images/a.png', bytes: 100, used: true }] }),
      ),
    );
    const onChoose = vi.fn();
    const show = async () => {
      renderWithProviders(
        editing(
          <ImageGalleryDialog
            modelId={MODEL}
            current="images/a.png"
            onChoose={onChoose}
            onCancel={nothing}
          />,
        ),
      );
      await settled();
    };
    if (later) {
      await show();
    }
    const answer = failReads(reads);
    await (later ? returnToWindow() : show());
    const [again] = againButtons();
    act(() => {
      again?.focus();
    });
    answer();
    await pressReadAgain();
    const place = screen.getByRole('group', { name: 'This has been read again.' });
    expect(document.activeElement).toBe(place);
    fireEvent.keyDown(place, { key: 'Enter' });
    expect(onChoose).not.toHaveBeenCalled();
    // As it is elsewhere in the dialog.
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledExactlyOnceWith({ kind: 'stored', path: 'images/a.png' });
  });
});

describe('the views of Save As Template (#562)', () => {
  function Opener() {
    const [open, setOpen] = useState(false);
    return open ? (
      <SaveAsTemplateDialog
        modelId={MODEL}
        onClose={() => {
          setOpen(false);
        }}
      />
    ) : (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open
      </button>
    );
  }
  const press = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await settled();
  };
  const views = () => screen.queryAllByRole('option').length;

  it('are read anew at each opening', async () => {
    const { client } = renderWithProviders(<Opener />);
    await press('Open');
    expect(views()).toBeGreaterThan(0);
    await press('Cancel');
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId', () => HttpResponse.json({ items: [] })),
    );
    // As an edit does, which marks what is read of the model.
    await act(() => client.invalidateQueries({ queryKey: queryKeys.model(MODEL) }));
    await press('Open');
    expect(views()).toBe(0);
    expect(alerts()).toEqual([]);
  });

  it('are tried once more before they are told as not read, as every read is', async () => {
    const { client } = renderWithProviders(<Opener />);
    // As the app has it, but for the wait before the second try.
    client.setDefaultOptions({ queries: { retry: 1, retryDelay: 1 } });
    let reads = 0;
    failReads(/\/tree$/, () => {
      reads += 1;
      return refused(503, 'Unavailable', STARTING);
    });
    await press('Open');
    expect(alerts()).toEqual([`The views could not be read: ${STARTING}`]);
    expect(reads).toBe(2);
    await pressReadAgain();
    expect(reads).toBe(4);
  });
});

describe('the users that Access... finds (#562)', () => {
  const find = (text: string) => {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
  };
  const show = async () => {
    renderWithProviders(<AccessDialog modelId={MODEL} name="Archisurance" onClose={nothing} />);
    await settled();
  };

  it('are not told as not read for a text that is still looked for, after another that failed', async () => {
    const answer = failReads(/query=noor/);
    await show();
    find('noor');
    await settled();
    expect(alerts()).toEqual([`The users could not be read: ${STARTING}`]);
    answer();
    const held = gate();
    server.use(
      http.get('*/api/users', async () => {
        await held.passed;
        return undefined;
      }),
    );
    find('mila');
    expect(alerts()).toEqual([]);
    held.open();
    await settled();
    expect(alerts()).toEqual([]);
  });

  it('are told as not read while the browser is offline, which reads them once it is back', async () => {
    await show();
    act(() => {
      onlineManager.setOnline(false);
    });
    find('noor');
    await settled();
    expect(alerts()).toEqual(['The users could not be read: The browser is offline.']);
    expect(againButtons()).toEqual([]);
    act(() => {
      onlineManager.setOnline(true);
    });
    await settled();
    expect(alerts()).toEqual([]);
    expect(screen.getByRole('option', { name: 'Choose Noor de Vries' })).toBeTruthy();
  });
});

describe('what a model has while the model itself could not be read (#562)', () => {
  const ofModel = new RegExp(`/api/models/${MODEL}$`);
  const none = 'The model has no specializations.';
  const SEARCHES = [
    {
      shell: 'the classic shell',
      show: () => inWorkbench(<TreePanel />),
      open: () => {
        fireEvent.click(screen.getByRole('button', { name: 'Search' }));
        fireEvent.click(screen.getByRole('button', { name: 'Filter options' }));
      },
      reading: 'Reading…',
    },
    {
      shell: 'the touch shell',
      show: () =>
        editing(<ModelSearch modelId={MODEL} open onClose={nothing} onChoose={nothing} />),
      open: () => {
        fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
        fireEvent.click(screen.getByRole('button', { name: 'Specializations' }));
      },
      reading: 'Searching…',
    },
  ];
  it.each(SEARCHES)(
    'is not told as no specializations in the search of $shell',
    async ({ show, open, reading }) => {
      const held = gate();
      const answer = failReads(ofModel);
      server.use(
        http.get(`*/api/models/${MODEL}`, async () => {
          await held.passed;
          return undefined;
        }),
      );
      const { client } = renderWithProviders(show());
      open();
      const group = () =>
        screen.getByText('Specializations').closest<HTMLElement>('details, section') ??
        document.body;
      expect(within(group()).getByText(reading)).toBeTruthy();
      expect(within(group()).queryByText(none)).toBeNull();
      held.open();
      await settled();
      expect(alerts(group())).toEqual([STARTING]);
      expect(within(group()).queryByText(none)).toBeNull();
      answer();
      await act(() => client.refetchQueries({ type: 'active' }));
      await settled();
      expect(alerts(group())).toEqual([]);
      expect(within(group()).getByText(none)).toBeTruthy();
    },
  );

  it.each([
    { shell: 'the classic shell', show: classicProperties, field: 'Specialization:' },
    { shell: 'the touch shell', show: touchDetails, field: 'Specialization' },
  ])('leaves the specialization of a concept in its field in $shell', async ({ show, field }) => {
    const profile = (id: string, name: string, conceptType: string) => ({
      id,
      name,
      conceptType,
    });
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({
          ...fixtures.model,
          profiles: [
            profile('p-supplier', 'Supplier', 'BusinessActor'),
            profile('p-partner', 'Partner', 'BusinessActor'),
            profile('p-lead', 'Lead', 'BusinessRole'),
          ],
        }),
      ),
      http.get(`*/api/models/:modelId/concepts/${CLIENT}`, () =>
        HttpResponse.json({
          ...fixtures.concepts[CLIENT],
          specializations: [{ id: 'p-partner', name: 'Partner' }],
        }),
      ),
    );
    const answer = failReads(ofModel);
    const { client } = renderWithProviders(show());
    const choose = screen.queryByRole('button', { name: 'Choose' });
    if (choose !== null) {
      fireEvent.click(choose);
    }
    const select = await screen.findByRole<HTMLSelectElement>('combobox', { name: field });
    await settled();
    expect(select.selectedOptions[0]?.textContent).toBe('Partner');
    // And offers the others of its class once the model is read.
    answer();
    await readAgain(client);
    expect([...select.options].map((each) => each.textContent)).toEqual([
      '(none)',
      'Partner',
      'Supplier',
    ]);
    expect(select.selectedOptions[0]?.textContent).toBe('Partner');
  });
});
