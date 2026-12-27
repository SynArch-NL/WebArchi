// @vitest-environment happy-dom

// The Specializations Manager (iteration 15, workset 7), as Archi's ProfilesManagerDialog edits a
// working copy of the specializations and applies it on OK as one "Change Specializations": the
// table by name with Restricted To and Instances, New with "Specialization N" of the default type, a
// name refused without a message, a type that stays while in use and takes the image away, Delete
// after its question, which ends alone when it is cancelled, an image chosen from the gallery, and the
// operations of OK.

import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, ProfilesResponse } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';

import { ManagerDialogs } from '../src/dialog/ManagerDialogs.tsx';
import { Notices } from '../src/editing/EditingControls.tsx';
import { closeManager, openSpecializationsManager } from '../src/model/managers.ts';
import { managerOperations } from '../src/dialog/SpecializationsManager.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  act(() => {
    closeManager();
  });
  cleanup();
});

const ITEMS: ProfilesResponse['items'] = [
  {
    id: 'p-partner',
    name: 'Partner',
    conceptType: 'BusinessActor',
    specialization: true,
    usage: 0,
    version: 'v-partner',
  },
  {
    id: 'p-customer',
    name: 'Customer',
    conceptType: 'BusinessActor',
    imagePath: 'images/customer.png',
    specialization: true,
    usage: 2,
    version: 'v-customer',
  },
  {
    id: 'p-server',
    name: 'Server',
    conceptType: 'Node',
    imagePath: 'images/customer.png',
    specialization: true,
    usage: 0,
    version: 'v-server',
  },
];

function routes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.get('*/api/models/:modelId/profiles', () => HttpResponse.json({ items: ITEMS })),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/images', () =>
      HttpResponse.json({ items: [{ path: 'images/customer.png', bytes: 10, used: true }] }),
    ),
    http.get('*/api/models/:modelId/image', () => new HttpResponse(null, { status: 404 })),
  );
  return sent;
}

/** The query client of the manager that `open` rendered last. */
let client: QueryClient | undefined;

async function open(conceptType?: string) {
  ({ client } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <ManagerDialogs modelId={fixtures.MODEL_ID} />
    </WorkbenchProvider>,
  ));
  act(() => {
    openSpecializationsManager(conceptType);
  });
  const dialog = await screen.findByRole('dialog', { name: 'Specializations Manager' });
  await within(dialog).findByRole('table');
  return dialog;
}

const names = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole('textbox')
    .map((input) => (input as HTMLInputElement).value);

const row = (dialog: HTMLElement, name: string) =>
  within(dialog)
    .getByRole('textbox', { name: `Name of ${name}` })
    .closest('tr') as HTMLElement;

function rename(dialog: HTMLElement, from: string, to: string) {
  const input = within(dialog).getByRole('textbox', { name: `Name of ${from}` });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: to } });
  fireEvent.blur(input);
}

describe('the Specializations Manager', () => {
  it('lists the specializations by name, with their types and instances', async () => {
    routes();
    const dialog = await open();
    expect(
      within(dialog).getByText("Create and Edit Specializations in 'Archisurance'."),
    ).toBeTruthy();
    expect(names(dialog)).toEqual(['Customer', 'Partner', 'Server']);
    const customer = row(dialog, 'Customer');
    expect(within(customer).getByRole('combobox')).toHaveProperty('disabled', true);
    expect(within(customer).getAllByRole('cell').at(-1)?.textContent).toBe('2');
    expect(within(row(dialog, 'Partner')).getByRole('combobox')).toHaveProperty('disabled', false);
    expect(within(row(dialog, 'Partner')).getAllByRole('cell').at(-1)?.textContent).toBe('');
  });

  it('makes "Specialization N" of the default type, and OK creates it', async () => {
    const sent = routes();
    const dialog = await open('BusinessRole');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New' }));
    rename(dialog, 'Specialization 1', 'Clerk');
    expect(names(dialog)).toEqual(['Customer', 'Partner', 'Server', 'Clerk']);
    expect(within(row(dialog, 'Clerk')).getByRole<HTMLSelectElement>('combobox').value).toBe(
      'BusinessRole',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'createProfile',
      name: 'Clerk',
      conceptType: 'BusinessRole',
    });
    expect(screen.queryByRole('dialog', { name: 'Specializations Manager' })).toBeNull();
  });

  it('refuses a taken name without a message, and takes a change of case', async () => {
    const sent = routes();
    const dialog = await open();
    rename(dialog, 'Partner', 'customer');
    expect(names(dialog)).toEqual(['Customer', 'Partner', 'Server']);
    rename(dialog, 'Customer', 'CUSTOMER');
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProfile',
      target: { kind: 'profile', id: 'p-customer' },
      name: 'CUSTOMER',
      expected: 'v-customer',
    });
  });

  it('deletes after its question, and a type without images takes the image away, as one edit', async () => {
    const sent = routes();
    const dialog = await open();
    fireEvent.click(row(dialog, 'Partner'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const question = await screen.findByRole('dialog', { name: 'Delete' });
    expect(
      within(question).getByText('Are you sure you want to delete these entries?'),
    ).toBeTruthy();
    fireEvent.click(within(question).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(names(dialog)).toEqual(['Customer', 'Server']);
    });
    fireEvent.change(within(row(dialog, 'Server')).getByRole('combobox'), {
      target: { value: 'Junction' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'deleteProfile',
          target: { kind: 'profile', id: 'p-partner' },
          expected: 'v-partner',
        },
        {
          type: 'setProfile',
          target: { kind: 'profile', id: 'p-server' },
          conceptType: 'Junction',
          imagePath: null,
          expected: 'v-server',
        },
      ],
    });
  });

  it('stays with what was typed when its question is cancelled, by back or by Escape (#595)', async () => {
    routes();
    const dialog = await open();
    rename(dialog, 'Partner', 'Supplier');
    const ask = async () => {
      fireEvent.click(row(dialog, 'Supplier'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
      return screen.findByRole<HTMLDialogElement>('dialog', { name: 'Delete' });
    };
    // Back in the touch shell sends the question a `cancel`, as the browser does.
    fireEvent(await ask(), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
    expect(names(dialog)).toEqual(['Customer', 'Supplier', 'Server']);
    // Escape while the focus is nowhere.
    await ask();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Specializations Manager' })).toBe(dialog);
    expect(names(dialog)).toEqual(['Customer', 'Supplier', 'Server']);
  });

  it('chooses an image of the model for the selected specializations', async () => {
    const sent = routes();
    const dialog = await open();
    fireEvent.click(row(dialog, 'Partner'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Image menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose Image...' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    fireEvent.doubleClick(
      await within(gallery).findByRole('option', { name: 'images/customer.png' }),
    );
    await waitFor(() => {
      expect(within(dialog).getByRole('img', { name: 'Preview' }).querySelector('img')).not.toBe(
        null,
      );
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProfile',
      target: { kind: 'profile', id: 'p-partner' },
      imagePath: 'images/customer.png',
      expected: 'v-partner',
    });
  });

  it('deletes only what it read when it opened, when the read is made again meanwhile', async () => {
    const sent = routes();
    const dialog = await open();
    // Another session adds a specialization, and the model's read is made again.
    const added = { ...ITEMS[0], id: 'p-new', name: 'New', version: 'v-new' } as const;
    server.use(
      http.get('*/api/models/:modelId/profiles', () =>
        HttpResponse.json({ items: [...ITEMS, added] }),
      ),
    );
    await act(async () => {
      await client?.refetchQueries({ queryKey: ['models', fixtures.MODEL_ID, 'profiles'] });
    });
    rename(dialog, 'Partner', 'Supplier');
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProfile',
      target: { kind: 'profile', id: 'p-partner' },
      name: 'Supplier',
      expected: 'v-partner',
    });
  });

  it('adds the same new image once for two specializations', async () => {
    const sent = routes();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        return HttpResponse.json({
          ...recorded.renameResult,
          ...(body.operation.type === 'addImage' ? { image: body.operation.path } : {}),
        });
      }),
    );
    const dialog = await open();
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      ),
      (character) => character.charCodeAt(0),
    );
    for (const name of ['Partner', 'Customer']) {
      fireEvent.click(row(dialog, name));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Image menu' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Choose Image...' }));
      const gallery = await screen.findByRole('dialog', { name: 'My Images' });
      // The manager's gallery has no Delete: its Cancel changes nothing.
      expect(within(gallery).queryByRole('button', { name: 'Delete' })).toBeNull();
      fireEvent.change(within(gallery).getByLabelText('Open from File...'), {
        target: { files: [new File([png.slice().buffer], 'logo.png', { type: 'image/png' })] },
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'My Images' })).toBeNull();
      });
      await waitFor(() => {
        expect(within(dialog).getByRole('img', { name: 'Preview' }).querySelector('img')).not.toBe(
          null,
        );
      });
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent.filter((each) => each.dryRun !== true)).toHaveLength(1);
    });
    const edit = sent.find((each) => each.dryRun !== true)?.operation as Extract<
      OperationRequest['operation'],
      { type: 'compound' }
    >;
    const adds = edit.operations.filter((operation) => operation.type === 'addImage');
    expect(adds).toHaveLength(1);
    const path = (adds[0] as { path: string }).path;
    expect(edit.operations.filter((operation) => operation.type === 'setProfile')).toEqual([
      expect.objectContaining({ target: { kind: 'profile', id: 'p-customer' }, imagePath: path }),
      expect.objectContaining({ target: { kind: 'profile', id: 'p-partner' }, imagePath: path }),
    ]);
  });

  it('reads the specializations again when the dry run of an image meets a conflict, as its notice says (#455)', async () => {
    const sent = routes();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        // Another image took the path since the gallery was read.
        return HttpResponse.json(
          {
            ...recorded.conflictError,
            code: 'ObjectExists',
            message: 'The model holds another image under that path',
            conflicts: [],
          },
          { status: 409 },
        );
      }),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <ManagerDialogs modelId={fixtures.MODEL_ID} />
        <Notices />
      </WorkbenchProvider>,
    );
    act(() => {
      openSpecializationsManager();
    });
    const dialog = await screen.findByRole('dialog', { name: 'Specializations Manager' });
    await within(dialog).findByRole('table');
    // The reads of the specializations from now on.
    let reads = 0;
    const started = ({ request }: { request: Request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname.endsWith('/profiles')) {
        reads += 1;
      }
    };
    server.events.on('request:start', started);
    onTestFinished(() => {
      server.events.removeListener('request:start', started);
    });
    fireEvent.click(row(dialog, 'Partner'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Image menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose Image...' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      ),
      (character) => character.charCodeAt(0),
    );
    fireEvent.change(within(gallery).getByLabelText('Open from File...'), {
      target: { files: [new File([png.slice().buffer], 'logo.png', { type: 'image/png' })] },
    });
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'was not done: The model holds another image under that path. The model has been read again.',
    );
    expect(sent.map((each) => [each.operation.type, each.dryRun])).toEqual([['addImage', true]]);
    await waitFor(() => {
      expect(reads).toBeGreaterThan(0);
    });
  });

  it('waits with OK until the image chosen is read and its path known', async () => {
    const sent = routes();
    // The dry run of the image answers only when the test lets it.
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.dryRun === true) {
          await answered;
        }
        return HttpResponse.json({
          ...recorded.renameResult,
          ...(body.operation.type === 'addImage' ? { image: body.operation.path } : {}),
        });
      }),
    );
    const dialog = await open();
    fireEvent.click(within(dialog).getByRole('button', { name: 'New' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Image menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose Image...' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      ),
      (character) => character.charCodeAt(0),
    );
    fireEvent.change(within(gallery).getByLabelText('Open from File...'), {
      target: { files: [new File([png.slice().buffer], 'logo.png', { type: 'image/png' })] },
    });
    await waitFor(() => {
      expect(sent.some((each) => each.dryRun === true)).toBe(true);
    });
    const ok = within(dialog).getByRole('button', { name: 'OK' });
    expect(ok).toHaveProperty('disabled', true);
    fireEvent.click(ok);
    expect(sent.filter((each) => each.dryRun !== true)).toHaveLength(0);
    answer();
    await waitFor(() => {
      expect(ok).toHaveProperty('disabled', false);
    });
    fireEvent.click(ok);
    await waitFor(() => {
      expect(sent.filter((each) => each.dryRun !== true)).toHaveLength(1);
    });
    const edit = sent.find((each) => each.dryRun !== true)?.operation as Extract<
      OperationRequest['operation'],
      { type: 'compound' }
    >;
    const [add, create] = edit.operations;
    expect(add?.type).toBe('addImage');
    expect(create).toMatchObject({
      type: 'createProfile',
      name: 'Specialization 1',
      imagePath: (add as { path: string }).path,
    });
  });

  it('shows no type for an imported specialization without one', async () => {
    routes();
    server.use(
      http.get('*/api/models/:modelId/profiles', () =>
        HttpResponse.json({
          items: [
            ...ITEMS,
            { ...ITEMS[0], id: 'p-free', name: 'Free', conceptType: '', version: 'v-free' },
          ],
        }),
      ),
    );
    const dialog = await open();
    expect(within(row(dialog, 'Free')).getByRole<HTMLSelectElement>('combobox').value).toBe('');
    expect(within(row(dialog, 'Partner')).getByRole<HTMLSelectElement>('combobox').value).toBe(
      'BusinessActor',
    );
  });

  it('selects the row that the focus comes into by the keyboard', async () => {
    routes();
    const dialog = await open();
    expect(row(dialog, 'Server').getAttribute('aria-selected')).toBe('false');
    fireEvent.focus(within(dialog).getByRole('textbox', { name: 'Name of Server' }));
    expect(row(dialog, 'Server').getAttribute('aria-selected')).toBe('true');
    expect(row(dialog, 'Partner').getAttribute('aria-selected')).toBe('false');
    // A click with Ctrl adds a row, and its focus does not take the others away.
    fireEvent.mouseDown(row(dialog, 'Partner'));
    fireEvent.focus(within(dialog).getByRole('textbox', { name: 'Name of Partner' }));
    fireEvent.click(row(dialog, 'Partner'), { ctrlKey: true });
    expect(row(dialog, 'Server').getAttribute('aria-selected')).toBe('true');
    expect(row(dialog, 'Partner').getAttribute('aria-selected')).toBe('true');
  });

  it('changes nothing on Cancel', async () => {
    const sent = routes();
    const dialog = await open();
    rename(dialog, 'Partner', 'Supplier');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Specializations Manager' })).toBeNull();
    });
    expect(sent).toHaveLength(0);
  });
});

describe('the operations of OK', () => {
  it('adds new images that the result shows first, then deletes, changes, and creates', () => {
    const add = { type: 'addImage' as const, path: 'images/_new.png', data: 'AA==' };
    const unusedAdd = { type: 'addImage' as const, path: 'images/_gone.png', data: 'AQ==' };
    const operations = managerOperations(
      [
        {
          id: 'a',
          name: 'A2',
          conceptType: 'Node',
          imagePath: 'images/_new.png',
          usage: 0,
          stored: { name: 'A', conceptType: 'Node', version: 'va' },
        },
        { id: 'c', name: 'C', conceptType: 'Node', usage: 0 },
      ],
      [
        { id: 'a', version: 'va' },
        { id: 'b', version: 'vb' },
      ],
      new Map([
        [add.path, add],
        [unusedAdd.path, unusedAdd],
      ]),
    );
    expect(operations.map((operation) => operation.type)).toEqual([
      'addImage',
      'deleteProfile',
      'setProfile',
      'createProfile',
    ]);
    expect(operations[0]).toBe(add);
  });

  it('renames a specialization after the one whose name it takes, which the app-api checks per step', () => {
    const stored = (name: string, version: string) => ({
      name,
      conceptType: 'BusinessActor',
      version,
    });
    const operations = managerOperations(
      [
        // A takes B's name, and B takes another.
        {
          id: 'a',
          name: 'Partner',
          conceptType: 'BusinessActor',
          usage: 0,
          stored: stored('Customer', 'va'),
        },
        {
          id: 'b',
          name: 'Supplier',
          conceptType: 'BusinessActor',
          usage: 0,
          stored: stored('Partner', 'vb'),
        },
      ],
      [
        { id: 'a', version: 'va' },
        { id: 'b', version: 'vb' },
      ],
      new Map(),
    );
    expect(
      operations.map((operation) => ('target' in operation ? operation.target : undefined)),
    ).toEqual([
      { kind: 'profile', id: 'b' },
      { kind: 'profile', id: 'a' },
    ]);
    // Two that swap their names wait for each other and stay in their order.
    const swapped = managerOperations(
      [
        {
          id: 'a',
          name: 'Partner',
          conceptType: 'BusinessActor',
          usage: 0,
          stored: stored('Customer', 'va'),
        },
        {
          id: 'b',
          name: 'customer',
          conceptType: 'BusinessActor',
          usage: 0,
          stored: stored('Partner', 'vb'),
        },
      ],
      [],
      new Map(),
    );
    expect(
      swapped.map((operation) => ('target' in operation ? operation.target : undefined)),
    ).toEqual([
      { kind: 'profile', id: 'a' },
      { kind: 'profile', id: 'b' },
    ]);
  });
});
