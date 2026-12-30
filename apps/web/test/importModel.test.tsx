// @vitest-environment happy-dom

// The import of another model into the open model (iteration 17): Archi's dialog with its options,
// kept per browser, the operation it sends, the Status Log, and Error in model.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useEditingActions, useUndoKeys } from '../src/editing/EditingContext.tsx';
import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { ExchangeDialogs } from '../src/exchange/ExchangeDialogs.tsx';
import {
  closeExchangeDialog,
  openCsvExport,
  openCsvImport,
  openModelImport,
} from '../src/exchange/exchangeDialogs.ts';
import { modelImportOptions } from '../src/exchange/importModel.ts';
import { WorkbenchProvider, type ModelAccess } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  act(() => {
    closeExchangeDialog();
  });
  cleanup();
});

const LOG: NonNullable<OperationResult['importLog']> = [
  { level: 'info', code: 'ElementAdded', labels: ['BA1'], objectIds: ['a'] },
  {
    level: 'warning',
    code: 'ConnectionRemoved',
    labels: ['Rel1', 'View 1'],
    objectIds: ['c', 'v'],
  },
];

function routes(answer: () => Response) {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return answer();
    }),
  );
  return sent;
}

function open() {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <ExchangeDialogs modelId={fixtures.MODEL_ID} />
    </WorkbenchProvider>,
  );
  act(() => {
    openModelImport(fixtures.MODEL_ID, 'Archisurance');
  });
  return screen.getByRole('dialog', { name: 'Import Model' });
}

function choose(dialog: HTMLElement, text = '<archimate:model/>') {
  const input = dialog.querySelector('input[type="file"]');
  if (input === null) {
    throw new Error('no file input');
  }
  fireEvent.change(input, { target: { files: [new File([text], 'other.archimate')] } });
}

describe('the import of another model into the open model', () => {
  it("offers Archi's options, and Import only with a file", () => {
    const dialog = open();
    expect(
      within(dialog).getByText('Import an Archi model into the currently selected model'),
    ).toBeTruthy();
    const update = within(dialog).getByRole('checkbox', {
      name: 'Update existing objects and folders',
    });
    const updateAll = within(dialog).getByRole('checkbox', {
      name: 'Update model information and top-level folders',
    });
    expect(update).toHaveProperty('checked', false);
    expect(updateAll).toHaveProperty('disabled', true);
    expect(
      within(dialog).getByRole('checkbox', { name: 'Show Status Dialog after importing' }),
    ).toHaveProperty('checked', true);
    expect(within(dialog).getByText('Provide a file name')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Import' })).toHaveProperty('disabled', true);

    // Update all is there only with update, and goes when update goes.
    fireEvent.click(update);
    expect(updateAll).toHaveProperty('disabled', false);
    fireEvent.click(updateAll);
    fireEvent.click(update);
    expect(updateAll).toHaveProperty('checked', false);
  });

  it('sends the file with the options as one importModel, and shows the Status Log', async () => {
    const sent = routes(() =>
      HttpResponse.json({ ...recorded.renameResult, importLog: LOG } satisfies OperationResult),
    );
    const dialog = open();
    choose(dialog, 'ABC');
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Update existing objects and folders' }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    const log = await screen.findByRole('log', { name: 'Status Log' });
    expect(sent).toEqual([
      { operation: { type: 'importModel', file: btoa('ABC'), update: true, updateAll: false } },
    ]);
    expect(log.textContent).toContain("[Info] Element added: 'BA1'");
    expect(log.textContent).toContain("[Warn] Connection 'Rel1' removed from View 'View 1'");
    // Warnings only.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Information' }));
    expect(log.textContent).not.toContain('BA1');
    expect(modelImportOptions()).toEqual({ update: true, updateAll: false, showStatus: true });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('says "Nothing updated." for an empty log, and shows none when it is off', async () => {
    routes(() => HttpResponse.json({ ...recorded.renameResult, importLog: [] }));
    let dialog = open();
    choose(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Nothing updated.')).toBeTruthy();
    // findByText also finds text that is not accessible yet; on a busy machine the checkbox was
    // not accessible right after the text had appeared, so the test waits for it too.
    expect(await screen.findByRole('checkbox', { name: 'Information' })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    cleanup();

    dialog = open();
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Show Status Dialog after importing' }),
    );
    choose(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it("shows Error in model for a result that Archi's model checker refuses", async () => {
    routes(() =>
      HttpResponse.json(
        {
          statusCode: 400,
          code: 'ModelCheckFailed',
          message: "Archi's model checker finds problems in the model",
          issues: [
            { code: 'DuplicateIdentifier', message: 'b: duplicate' },
            { code: 'IssuesNotListed', message: '7 more problems are not listed' },
            { code: 'DuplicateIdentifier', message: 'a: duplicate' },
          ],
        },
        { status: 400 },
      ),
    );
    const dialog = open();
    choose(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    const error = await screen.findByRole('dialog', { name: 'Error in model' });
    expect(error.textContent).toContain('There was an error in model: Archisurance');
    expect(
      within(error)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['a: duplicate', 'b: duplicate', '7 more problems are not listed']);
  });

  it("shows Import Model with Archi's reason for another refusal", async () => {
    routes(() =>
      HttpResponse.json(
        {
          statusCode: 400,
          code: 'ImportConflict',
          message: 'refused',
          issues: [
            {
              code: 'ClassMismatch',
              message: 'Found object with same id but different class: BusinessRole x',
            },
          ],
        },
        { status: 400 },
      ),
    );
    const dialog = open();
    choose(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    expect(
      await screen.findByText(
        'Error importing: Found object with same id but different class: BusinessRole x',
      ),
    ).toBeTruthy();
  });
});

const IMPORTS = [
  { type: 'importModel', open: openModelImport, name: 'other.archimate' },
  { type: 'importCsv', open: openCsvImport, name: 'elements.csv' },
];

describe('an import that still reads its file (#567)', () => {
  /** An edit before it, and the keys of an Undo. */
  function Edit() {
    const editing = useEditingActions();
    useUndoKeys(editing);
    return (
      <button
        onClick={() => {
          void editing.run('An edit', { type: 'setPurpose', purpose: 'Why', expected: 'v' });
        }}
      >
        Edit
      </button>
    );
  }

  /** Makes an edit, and asks for the import of a file that is read once `read` is there. */
  const startImport = async (
    { open: openImport, name }: (typeof IMPORTS)[number],
    read: Promise<unknown>,
  ) => {
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <Edit />
        <UndoRedo />
        <ExchangeDialogs modelId={fixtures.MODEL_ID} />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await screen.findByRole('button', { name: 'Undo An edit' });
    act(() => {
      openImport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog');
    const file = new File(['"ID"'], name);
    Object.defineProperties(file, {
      text: { value: () => read.then(() => '"ID"') },
      arrayBuffer: { value: () => read.then(() => new ArrayBuffer(4)) },
    });
    fireEvent.change(dialog.querySelector('input[type="file"]') ?? dialog, {
      target: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /^Import/ }));
    return dialog;
  };

  it.each(IMPORTS)('gives its place up when the file cannot be read: $type', async (each) => {
    const sent = routes(() => HttpResponse.json(recorded.renameResult));
    const read = gate();
    const dialog = await startImport(
      each,
      read.passed.then(() => Promise.reject(new Error('The file has moved'))),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(sent).toHaveLength(1);
    read.open();
    expect(await within(dialog).findByText(/The file has moved/)).toBeTruthy();
    await waitFor(() => {
      expect(sent.map(({ operation }) => operation.type)).toEqual(['setPurpose', 'setPurpose']);
    });
  });

  it.each(IMPORTS)('has its place before an Undo: $type', async (each) => {
    const { type } = each;
    const sent: string[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        sent.push(operation.type);
        // The Undo of an import is a delete.
        const inverse = operation.type === type ? { type: 'delete', targets: [] } : operation;
        return HttpResponse.json({ ...recorded.renameResult, inverse });
      }),
    );
    const read = gate();
    await startImport(each, read.passed);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(sent).toEqual(['setPurpose']);
    read.open();
    await waitFor(() => {
      expect(sent).toEqual(['setPurpose', type, 'delete']);
    });
  });
});

describe('an import by a user who may only read the model by the time of the press (#678)', () => {
  /** The dialogs of an owner, and a button that makes the user a reader. */
  function WithAccess() {
    const [access, setAccess] = useState<ModelAccess>(OWNER);
    return (
      <WorkbenchProvider access={access} modelId={fixtures.MODEL_ID}>
        <Notices />
        <button
          onClick={() => {
            setAccess({ role: 'reader', manage: false });
          }}
        >
          Make reader
        </button>
        <ExchangeDialogs modelId={fixtures.MODEL_ID} />
      </WorkbenchProvider>
    );
  }

  it.each(IMPORTS)('tells so once, and closes: $type', async ({ open: openImport, name }) => {
    const sent = routes(() => HttpResponse.json(recorded.renameResult));
    renderWithProviders(<WithAccess />);
    act(() => {
      openImport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.change(dialog.querySelector('input[type="file"]') ?? dialog, {
      target: { files: [new File(['"ID"'], name)] },
    });
    fireEvent.click(screen.getByText('Make reader'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText('You may read this model, not change it.')).toBeTruthy();
    expect(sent).toEqual([]);
  });
});

it.each(IMPORTS)(
  'an import that is answered after the user left its model leaves another dialog open (#678): $type',
  async ({ open: openImport, name }) => {
    const answer = gate();
    let answered = 0;
    server.use(
      http.post('*/api/models/:modelId/operations', async () => {
        await answer.passed;
        answered += 1;
        return HttpResponse.json(recorded.renameResult);
      }),
    );
    function Leaving() {
      const [left, setLeft] = useState(false);
      return left ? (
        <ExchangeDialogs />
      ) : (
        <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
          <button
            onClick={() => {
              setLeft(true);
            }}
          >
            Leave
          </button>
          <ExchangeDialogs modelId={fixtures.MODEL_ID} />
        </WorkbenchProvider>
      );
    }
    renderWithProviders(<Leaving />);
    act(() => {
      openImport(fixtures.MODEL_ID, 'Archisurance');
    });
    const dialog = screen.getByRole('dialog');
    fireEvent.change(dialog.querySelector('input[type="file"]') ?? dialog, {
      target: { files: [new File(['"ID"'], name)] },
    });
    // Import Model closes only without its Status Log.
    for (const box of within(dialog).queryAllByRole('checkbox', { name: /^Show Status Dialog/ })) {
      fireEvent.click(box);
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    fireEvent.click(screen.getByText('Leave'));
    act(() => {
      openCsvExport(fixtures.MODEL_ID, 'Archisurance');
    });
    const other = screen.getByRole('dialog');
    answer.open();
    await waitFor(() => {
      expect(answered).toBe(1);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByRole('dialog')).toBe(other);
  },
);
