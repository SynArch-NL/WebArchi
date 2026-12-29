// @vitest-environment happy-dom

// The editing foundation (iteration 10, workset 3): an edit goes to the operations route with the
// version that the read model answered, Undo and Redo send the inverses of the answers under the
// command's label, a refused edit or undo shows why, the keys act outside text fields, and what
// shows the model reads it again after an edit. The app-api's answers are recorded
// (fixtures/operations.ts).

import { QueryObserver, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AppApiError, type Operation, type OperationRequest } from '@webarchi/app-api-client';
import { expectations } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { Activity, useEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';

import {
  FRESH_FOR_MS,
  folderQuery,
  modelQuery,
  readQuery,
  useModel,
  viewQuery,
} from '../src/api/queries.ts';
import {
  CONFIRMING_READ_QUIET_MS,
  EditingProvider,
  useEditingActions,
  useEditingRest,
  useUndoKeys,
} from '../src/editing/EditingContext.tsx';
import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { OperationFailure, readVersions } from '../src/editing/operations.ts';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

useLayoutHeight(2000);
useFixtureServer();
afterEach(() => {
  cleanup();
});

const CLIENT = '1337';
const client = fixtures.concepts[CLIENT];
if (client === undefined) {
  throw new Error('The fixtures have no Client');
}

const rename: Operation = {
  type: 'rename',
  target: { kind: 'concept', id: CLIENT },
  name: 'Client (renamed)',
  expected: client.version,
};

/** Answers the operations route with the given answers in turn, and keeps what it was sent. */
function operationsRoute(...answers: Response[]) {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      const answer = answers.shift();
      if (answer === undefined) {
        throw new Error('The test expected no more operations');
      }
      return answer;
    }),
  );
  return sent;
}

function Harness() {
  const editing = useEditingActions();
  useUndoKeys(editing);
  const model = useModel(fixtures.MODEL_ID);
  return (
    <>
      <UndoRedo />
      <Notices />
      <button
        type="button"
        onClick={() => {
          void editing.run('Rename', rename);
        }}
      >
        Rename Client
      </button>
      <input aria-label="A text field" />
      <output aria-label="model">{model.data?.name}</output>
    </>
  );
}

function renderHarness(children: React.ReactNode = null) {
  return renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <Harness />
      {children}
    </WorkbenchProvider>,
  );
}

const button = (name: string) => screen.getByRole('button', { name });

describe('editing a model', () => {
  it('sends an edit with the version read, and undoes and redoes it with the inverses', async () => {
    const sent = operationsRoute(
      HttpResponse.json(recorded.renameResult),
      HttpResponse.json(recorded.renameUndoResult),
      HttpResponse.json(recorded.renameResult),
    );
    renderHarness();
    expect(button('Undo')).toHaveProperty('disabled', true);
    expect(button('Redo')).toHaveProperty('disabled', true);
    fireEvent.click(button('Rename Client'));
    await screen.findByRole('button', { name: 'Undo Rename' });
    expect(sent[0]).toEqual({ operation: rename });

    fireEvent.click(button('Undo Rename'));
    await screen.findByRole('button', { name: 'Redo Rename' });
    expect(sent[1]).toEqual({ operation: recorded.renameResult.inverse });
    expect(button('Undo')).toHaveProperty('disabled', true);

    fireEvent.click(button('Redo Rename'));
    await screen.findByRole('button', { name: 'Undo Rename' });
    expect(sent[2]).toEqual({ operation: recorded.renameUndoResult.inverse });
    expect(button('Undo Rename').title).toBe('Undo Rename (Ctrl+Z)');
  });

  it('says why an edit was not made, and keeps nothing to undo', async () => {
    operationsRoute(HttpResponse.json(recorded.conflictError, { status: 409 }));
    renderHarness();
    fireEvent.click(button('Rename Client'));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Rename was not done: what it changes was changed since it was read, perhaps by someone ' +
        'else. The model has been read again.',
    );
    expect(button('Undo')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("gives the app-api's reason for a refusal of a rule", async () => {
    operationsRoute(HttpResponse.json(recorded.fixedFolderError, { status: 400 }));
    renderHarness();
    fireEvent.click(button('Rename Client'));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      `Rename was not done: ${recorded.fixedFolderError.message}`,
    );
  });

  it('drops an undo that the app-api refuses from the history, and says so', async () => {
    operationsRoute(
      HttpResponse.json(recorded.renameResult),
      HttpResponse.json(recorded.conflictError, { status: 409 }),
    );
    renderHarness();
    fireEvent.click(button('Rename Client'));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo Rename' }));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Undo Rename was not possible, so it has left the undo history: what it changes was ' +
        'changed since it was read, perhaps by someone else',
    );
    expect(button('Undo')).toHaveProperty('disabled', true);
    expect(button('Redo')).toHaveProperty('disabled', true);
  });

  it('keeps an undo refused as busy and a redo refused by a timeout in the history, with the notice that fits (#487)', async () => {
    const busy = (code: string, message: string) =>
      HttpResponse.json({ code, message }, { status: 503 });
    const sent = operationsRoute(
      HttpResponse.json(recorded.renameResult),
      busy(
        'FileReadBusy',
        'The file was not read: it waited 10 s behind the reading of other files. Send it again',
      ),
      HttpResponse.json(recorded.renameUndoResult),
      busy('FileReadTimeout', 'The file was not read within 30 s'),
      HttpResponse.json(recorded.renameResult),
    );
    renderHarness();
    fireEvent.click(button('Rename Client'));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo Rename' }));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Undo Rename was not possible now: The file was not read: it waited 10 s behind the ' +
        'reading of other files. Send it again. It stays in the undo history; try again.',
    );
    await waitFor(() => {
      expect(button('Undo Rename')).toHaveProperty('disabled', false);
    });
    expect(button('Redo')).toHaveProperty('disabled', true);

    fireEvent.click(button('Undo Rename'));
    await screen.findByRole('button', { name: 'Redo Rename' });
    expect(sent[2]).toEqual({ operation: recorded.renameResult.inverse });
    expect(sent[1]).toEqual(sent[2]);

    fireEvent.click(button('Redo Rename'));
    await waitFor(() => {
      expect(screen.getAllByRole('alert')).toHaveLength(2);
    });
    expect(screen.getAllByRole('alert')[1]?.textContent).toContain(
      'Redo Rename was not possible now: The file was not read within 30 s. It stays in the ' +
        'redo history for one more try.',
    );
    await waitFor(() => {
      expect(button('Redo Rename')).toHaveProperty('disabled', false);
    });
    fireEvent.click(button('Redo Rename'));
    await screen.findByRole('button', { name: 'Undo Rename' });
    expect(sent[4]).toEqual({ operation: recorded.renameUndoResult.inverse });
  });

  it('undoes with Ctrl+Z and redoes with Ctrl+Y or Ctrl+Shift+Z, but not inside a text field', async () => {
    const sent = operationsRoute(
      HttpResponse.json(recorded.renameResult),
      HttpResponse.json(recorded.renameUndoResult),
      HttpResponse.json(recorded.renameResult),
      HttpResponse.json(recorded.renameUndoResult),
      HttpResponse.json(recorded.renameResult),
    );
    renderHarness();
    fireEvent.click(button('Rename Client'));
    await screen.findByRole('button', { name: 'Undo Rename' });

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'A text field' }), {
      key: 'z',
      ctrlKey: true,
    });
    expect(sent).toHaveLength(1);

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await screen.findByRole('button', { name: 'Redo Rename' });
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    await screen.findByRole('button', { name: 'Undo Rename' });
    fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: false });
    await screen.findByRole('button', { name: 'Redo Rename' });
    fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true });
    await screen.findByRole('button', { name: 'Undo Rename' });
    expect(sent.map((request) => request.operation)).toEqual([
      rename,
      recorded.renameResult.inverse,
      recorded.renameUndoResult.inverse,
      recorded.renameResult.inverse,
      recorded.renameUndoResult.inverse,
    ]);
  });

  it('leaves the keys to an open question: no undo behind it', async () => {
    const sent = operationsRoute(HttpResponse.json(recorded.renameResult));
    renderHarness(
      <ConfirmDialog
        title="Delete"
        question="Sure?"
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    );
    fireEvent.click(button('Rename Client'));
    await screen.findByRole('button', { name: 'Undo Rename' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Yes' }), { key: 'z', ctrlKey: true });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Undo Rename' })).toBeTruthy();
  });

  it('reads the model and the open folders of the tree again after an edit', async () => {
    operationsRoute(HttpResponse.json(recorded.renameResult));
    let modelReads = 0;
    const actors = Object.entries(fixtures.folders).find(([, folder]) =>
      folder.items.some((item) => item.id === CLIENT),
    );
    if (actors === undefined) {
      throw new Error('The fixtures have no folder with Client');
    }
    const [actorsId, actorsFolder] = actors;
    let renamed = false;
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () => {
        modelReads += 1;
        return HttpResponse.json(fixtures.model);
      }),
      http.get(`*/api/models/${fixtures.MODEL_ID}/tree/${actorsId}`, () =>
        HttpResponse.json(
          renamed
            ? {
                ...actorsFolder,
                items: actorsFolder.items.map((item) =>
                  item.id === CLIENT
                    ? {
                        ...item,
                        name: 'Client (renamed)',
                        label: 'Client (renamed)',
                        text: 'Client (renamed)',
                      }
                    : item,
                ),
              }
            : actorsFolder,
        ),
      ),
    );
    renderHarness(<ModelTree />);
    // Open the folders down to Client.
    for (const name of ['Business', actorsFolder.folder.text]) {
      fireEvent.doubleClick(await screen.findByRole('treeitem', { name }));
    }
    await screen.findByRole('treeitem', { name: 'Client' });
    await waitFor(() => {
      expect(modelReads).toBeGreaterThan(0);
    });
    const before = modelReads;
    renamed = true;
    fireEvent.click(button('Rename Client'));
    await screen.findByRole('treeitem', { name: 'Client (renamed)' });
    await waitFor(() => {
      expect(modelReads).toBeGreaterThan(before);
    });
  });
});

// What a control that shows a choice before its read follows (`model/appliedValue.ts`).
describe('the rest of the editing (#305)', () => {
  it('comes once an edit is answered and what it changed is read again', async () => {
    const answer = gate();
    const read = gate();
    let reads = 0;
    server.use(
      http.post('*/api/models/:modelId/operations', async () => {
        await answer.passed;
        return HttpResponse.json(recorded.renameResult);
      }),
      http.get('*/api/models/:modelId', async () => {
        reads += 1;
        await (reads === 1 ? undefined : read.passed);
        return HttpResponse.json(fixtures.model);
      }),
    );
    const seen = { rests: 0, atRest: () => false };
    function Probe() {
      seen.rests = useEditingRest();
      const { atRest, notice } = useEditingActions();
      seen.atRest = atRest;
      return (
        <button
          type="button"
          onClick={() => {
            notice('Something');
          }}
        >
          Tell something
        </button>
      );
    }
    renderHarness(<Probe />);
    await waitFor(() => {
      expect(screen.getByLabelText('model').textContent).toBe(fixtures.model.name);
    });
    expect(seen.atRest()).toBe(true);
    const { rests } = seen;
    fireEvent.click(button('Rename Client'));
    expect(seen.atRest()).toBe(false);
    // A message looks whether the editing is at rest, which it is not while an edit is under way.
    fireEvent.click(button('Tell something'));
    expect(seen.rests).toBe(rests);
    answer.open();
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(seen.atRest()).toBe(false);
    expect(seen.rests).toBe(rests);
    read.open();
    await waitFor(() => {
      expect(seen.rests).toBe(rests + 1);
    });
    expect(seen.atRest()).toBe(true);
  });
});

// A dry run before an edit, as a delete's question asks it, expects what the edit will expect at
// its turn: the versions after the user's own edits before it, once they are answered (#449).
describe('a dry run after an own edit', () => {
  const remove: Extract<Operation, { type: 'delete' }> = {
    type: 'delete',
    targets: [{ target: { kind: 'concept', id: CLIENT }, expected: client.version }],
  };

  function DryRunHarness() {
    const editing = useEditingActions();
    const [impact, setImpact] = useState('');
    return (
      <>
        <UndoRedo />
        <button
          type="button"
          onClick={() => {
            void editing.run('Rename', rename);
          }}
        >
          Rename Client
        </button>
        <button
          type="button"
          onClick={() => {
            void editing.dryRun(remove).then(
              (result) => {
                setImpact(String(result.impact?.concepts.length ?? 0));
              },
              () => {
                setImpact('refused');
              },
            );
          }}
        >
          Check the delete
        </button>
        <output aria-label="impact">{impact}</output>
      </>
    );
  }

  it('waits for the own edit, and expects the version after it; it keeps nothing for Undo', async () => {
    const after = recorded.renameResult.versions[0]?.version;
    const sent = operationsRoute(
      HttpResponse.json(recorded.renameResult),
      // A dry run's answer names the version that the edit would give: the client keeps none of it.
      HttpResponse.json({
        ...recorded.deleteDryRun,
        versions: [{ target: { kind: 'concept', id: CLIENT }, version: 'v-of-the-dry-run' }],
      }),
      HttpResponse.json(recorded.renameResult),
      HttpResponse.json(recorded.renameUndoResult),
      HttpResponse.json(recorded.renameUndoResult),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <DryRunHarness />
      </WorkbenchProvider>,
    );
    // The check right after the rename, before its answer.
    fireEvent.click(button('Rename Client'));
    fireEvent.click(button('Check the delete'));
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'impact' }).textContent).not.toBe('');
    });
    expect(sent).toEqual([
      { operation: rename },
      {
        operation: {
          ...remove,
          targets: [{ target: { kind: 'concept', id: CLIENT }, expected: after }],
        },
        dryRun: true,
      },
    ]);
    // An edit after the dry run still expects the version after the own rename, not the dry run's.
    fireEvent.click(button('Rename Client'));
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]).toEqual({ operation: { ...rename, expected: after } });
    // Undo goes back over the two renames only: the dry run left no entry.
    await waitFor(() => {
      expect(button('Undo Rename')).toHaveProperty('disabled', false);
    });
    fireEvent.click(button('Undo Rename'));
    await waitFor(() => {
      expect(sent).toHaveLength(4);
    });
    await waitFor(() => {
      expect(button('Undo Rename')).toHaveProperty('disabled', false);
    });
    fireEvent.click(button('Undo Rename'));
    await waitFor(() => {
      expect(sent).toHaveLength(5);
    });
    await waitFor(() => {
      expect(button('Undo')).toHaveProperty('disabled', true);
    });
    expect(sent.slice(3).map((each) => each.operation.type)).toEqual(['rename', 'rename']);
  });

  it('meets one conflict when someone else gave the concept back what it was, and then goes by the read (#570)', async () => {
    const after = recorded.renameResult.versions[0]?.version ?? '';
    const sent = operationsRoute(
      HttpResponse.json(recorded.renameResult),
      HttpResponse.json(
        {
          ...recorded.conflictError,
          conflicts: [{ target: { kind: 'concept', id: CLIENT }, expected: after, version: 'v1' }],
        },
        { status: 409 },
      ),
      HttpResponse.json(recorded.deleteDryRun),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <DryRunHarness />
      </WorkbenchProvider>,
    );
    fireEvent.click(button('Rename Client'));
    for (const answer of ['refused', String(recorded.deleteDryRun.impact?.concepts.length)]) {
      fireEvent.click(button('Check the delete'));
      await waitFor(() => {
        expect(screen.getByRole('status', { name: 'impact' }).textContent).toBe(answer);
      });
    }
    const expected = sent
      .slice(1)
      .flatMap(({ operation }) =>
        (operation as typeof remove).targets.map((each) => each.expected),
      );
    expect(expected).toEqual([after, client.version]);
  });
});

// What a refusal says of the versions that the own edits led to: a conflict ends the following of the
// objects that it is about, and of no other (#570).
describe('an edit of two objects after one that was refused', () => {
  const [first, second] = [
    { kind: 'component', id: 'first' },
    { kind: 'component', id: 'second' },
  ] as const;
  const both: Operation = {
    type: 'compound',
    operations: [
      { type: 'rename', target: first, name: 'x', expected: 'first, as read' },
      { type: 'rename', target: second, name: 'x', expected: 'second, as read' },
    ],
  };
  const conflict = { target: second, expected: 'second, after', version: 'second, by another' };

  function BothHarness() {
    const editing = useEditingActions();
    return (
      <button
        type="button"
        onClick={() => {
          void editing.run('Rename', both);
        }}
      >
        Rename both
      </button>
    );
  }

  it.each([
    [
      'as a conflict that names one of them, follows the other',
      { conflicts: [conflict] },
      ['first, after', 'second, as read'],
    ],
    [
      'as a conflict that names none, goes by the read',
      { conflicts: undefined },
      ['first, as read', 'second, as read'],
    ],
    [
      'for no version, follows both',
      { code: 'ObjectExists', conflicts: undefined },
      ['first, after', 'second, after'],
    ],
  ])('%s', async (_what, refusal, expected) => {
    const stored = {
      ...recorded.renameResult,
      versions: [
        { target: first, version: 'first, after' },
        { target: second, version: 'second, after' },
      ],
    };
    const sent = operationsRoute(
      HttpResponse.json(stored),
      HttpResponse.json({ ...recorded.conflictError, ...refusal }, { status: 409 }),
      HttpResponse.json(stored),
    );
    renderHarness(<BothHarness />);
    // Stored, refused, and the one after it.
    fireEvent.click(button('Rename both'));
    fireEvent.click(button('Rename both'));
    fireEvent.click(button('Rename both'));
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(
      sent.map(({ operation }) => expectations(operation).map((each) => each.expected)),
    ).toEqual([['first, as read', 'second, as read'], ['first, after', 'second, after'], expected]);
  });
});

// A dry run refused as a conflict reads the model again, as a refused edit does, so that the notice
// of its refusal, the edit's, says what happened (#455).
describe('a dry run refused', () => {
  const remove: Operation = {
    type: 'delete',
    targets: [{ target: { kind: 'concept', id: CLIENT }, expected: client.version }],
  };

  /** What a step before the delete, such as a read of its versions, failed with. */
  const before: { current: unknown } = { current: undefined };

  function RefusedHarness() {
    const editing = useEditingActions();
    const model = useModel(fixtures.MODEL_ID);
    return (
      <>
        <Notices />
        <button
          type="button"
          onClick={() => {
            editing.dryRun(remove).then(
              () => undefined,
              (error: unknown) => {
                editing.report('Delete', error);
              },
            );
          }}
        >
          Check the delete
        </button>
        <button
          type="button"
          onClick={() => {
            editing.report('Delete', before.current);
          }}
        >
          Fail before the delete
        </button>
        <output aria-label="model">{model.data?.name}</output>
      </>
    );
  }

  /** Counts the reads of the model's details from now on. */
  function countModelReads() {
    const count = { reads: 0 };
    server.use(
      http.get('*/api/models/:modelId', () => {
        count.reads += 1;
        return HttpResponse.json(fixtures.model);
      }),
    );
    return count;
  }

  it('as a conflict reads the model again, as its notice says', async () => {
    const count = countModelReads();
    const sent = operationsRoute(HttpResponse.json(recorded.conflictError, { status: 409 }));
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <RefusedHarness />
      </WorkbenchProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'model' }).textContent).not.toBe('');
    });
    const before = count.reads;
    fireEvent.click(button('Check the delete'));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Delete was not done: what it changes was changed since it was read, perhaps by someone ' +
        'else. The model has been read again.',
    );
    expect(sent).toEqual([{ operation: remove, dryRun: true }]);
    await waitFor(() => {
      expect(count.reads).toBeGreaterThan(before);
    });
  });

  it('for a rule reads nothing again, as a refused edit does not, and its notice says nothing of it', async () => {
    const count = countModelReads();
    operationsRoute(HttpResponse.json(recorded.fixedFolderError, { status: 400 }));
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <RefusedHarness />
      </WorkbenchProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'model' }).textContent).not.toBe('');
    });
    const before = count.reads;
    fireEvent.click(button('Check the delete'));
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      `Delete was not done: ${recorded.fixedFolderError.message}`,
    );
    expect(notice.textContent).not.toContain('read again');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(count.reads).toBe(before);
  });

  /** Renders the harness, clicks `name`, and returns the notice and the reads before the click. */
  async function failWith(name: string) {
    const count = countModelReads();
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <RefusedHarness />
      </WorkbenchProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'model' }).textContent).not.toBe('');
    });
    const readsBefore = count.reads;
    fireEvent.click(button(name));
    const notice = await screen.findByRole('alert');
    return { count, readsBefore, notice };
  }

  it('for no access reads the model and its access again, as a refused edit does', async () => {
    operationsRoute(
      HttpResponse.json(
        { code: 'Forbidden', message: 'You may not change this model' },
        { status: 403 },
      ),
    );
    const { count, readsBefore, notice } = await failWith('Check the delete');
    expect(notice.textContent).toContain('Delete was not done: You may not change this model');
    await waitFor(() => {
      expect(count.reads).toBeGreaterThan(readsBefore);
    });
  });

  it('with an outcome not known reads the model again, and says that nothing was changed', async () => {
    operationsRoute(HttpResponse.json({ message: 'Bad gateway' }, { status: 502 }));
    const { count, readsBefore, notice } = await failWith('Check the delete');
    // A dry run writes nothing: it was not done, and the view takes no change to wait for.
    expect(notice.textContent).toMatch(
      /Delete was not done: .+\. Nothing was changed, and the model has been read again\./,
    );
    expect(notice.textContent).not.toContain('is not known');
    await waitFor(() => {
      expect(count.reads).toBeGreaterThan(readsBefore);
    });
  });

  it('before it was sent, with nothing found, reads nothing again and does not say so', async () => {
    before.current = new Error('The versions could not be read');
    const sent = operationsRoute(HttpResponse.json(recorded.conflictError, { status: 409 }));
    const { count, readsBefore, notice } = await failWith('Fail before the delete');
    expect(notice.textContent).toContain('Delete was not done: The versions could not be read');
    expect(notice.textContent).not.toContain('read again');
    expect(notice.textContent).not.toContain('not known');
    expect(sent).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(count.reads).toBe(readsBefore);
  });

  it('before it was sent, with no access, reads the model and its access again, as a sent edit does', async () => {
    before.current = new AppApiError(403, 'You may not change this model', 'Forbidden');
    const sent = operationsRoute(HttpResponse.json(recorded.conflictError, { status: 409 }));
    const { count, readsBefore, notice } = await failWith('Fail before the delete');
    expect(notice.textContent).toContain('Delete was not done: You may not change this model');
    expect(notice.textContent).not.toContain('read again');
    expect(sent).toEqual([]);
    await waitFor(() => {
      expect(count.reads).toBeGreaterThan(readsBefore);
    });
  });

  it('before it was sent, with the object gone, reads the model again, as its notice says', async () => {
    before.current = new OperationFailure(404, {
      code: 'ObjectNotFound',
      message: 'The model has no concept',
    });
    const { count, readsBefore, notice } = await failWith('Fail before the delete');
    expect(notice.textContent).toContain('The model has been read again.');
    await waitFor(() => {
      expect(count.reads).toBeGreaterThan(readsBefore);
    });
  });
});

describe('reading the versions of a selection', () => {
  it('reads at most 100 IDs per call, and keeps the URL short', async () => {
    const queries: string[][] = [];
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        queries.push(ids);
        return HttpResponse.json({
          items: ids
            .filter((id) => id !== 'missing')
            .map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: ids.filter((id) => id === 'missing'),
        });
      }),
    );
    const ids = [...Array.from({ length: 250 }, (_, index) => `id-${String(index)}`), 'missing'];
    const versions = await readVersions(fixtures.MODEL_ID, [...ids, 'id-1']);
    expect(queries.map((query) => query.length)).toEqual([100, 100, 51]);
    expect(versions.size).toBe(250);
    expect(versions.get('id-7')?.version).toBe('v-id-7');
    expect(versions.has('missing')).toBe(false);

    queries.length = 0;
    const long = Array.from({ length: 60 }, (_, index) => `${'x'.repeat(190)}${String(index)}`);
    await readVersions(fixtures.MODEL_ID, long);
    expect(queries.length).toBeGreaterThan(1);
    for (const query of queries) {
      expect(
        query.map((id) => `ids=${encodeURIComponent(id)}&`).join('').length,
      ).toBeLessThanOrEqual(6000);
    }
  });

  it('answers the recorded versions as the app-api gives them', async () => {
    server.use(
      http.get('*/api/models/:modelId/versions', () => HttpResponse.json(recorded.versions)),
    );
    const versions = await readVersions(fixtures.MODEL_ID, [CLIENT, 'missing']);
    expect(versions.get(CLIENT)?.target).toEqual({ kind: 'concept', id: CLIENT });
    expect(recorded.versions.missing).toEqual(['missing']);
  });
});

/** The Layered View of the fixtures, and its first object: a group at the top level. */
const LAYERED = '4056';
const GROUP = '4096';
const move: Operation = {
  type: 'setBounds',
  changes: [
    {
      target: { kind: 'component', id: GROUP },
      expected: 'v1',
      bounds: { x: 24, y: 24, width: 300, height: 200 },
    },
  ],
};
const moveResult = {
  ...recorded.renameResult,
  versions: [{ target: { kind: 'view' as const, id: LAYERED }, version: 'v2' }],
  inverse: move,
};

/** Reads the Layered View, as an open view does, and makes a move in it with a hold around it. */
function MoveHarness() {
  const editing = useEditingActions();
  const client = useQueryClient();
  const view = useQuery(viewQuery(fixtures.MODEL_ID, LAYERED));
  const model = useModel(fixtures.MODEL_ID);
  const release = useRef<(() => void) | undefined>(undefined);
  const viewName: unknown = view.data?.view.name;
  return (
    <>
      <output aria-label="view">{typeof viewName === 'string' ? viewName : ''}</output>
      <output aria-label="last change">{model.data?.lastChange?.at ?? ''}</output>
      <button
        type="button"
        onClick={() => {
          void client.refetchQueries({ queryKey: ['models', fixtures.MODEL_ID], exact: true });
        }}
      >
        Read the model
      </button>
      <button
        type="button"
        onClick={() => {
          void editing.run('Move', move, undefined, undefined, `view:${LAYERED}`);
        }}
      >
        Move
      </button>
      <button
        type="button"
        onClick={() => {
          release.current = editing.hold();
        }}
      >
        Hold
      </button>
      <button
        type="button"
        onClick={() => {
          release.current?.();
        }}
      >
        Release
      </button>
    </>
  );
}

/** Two views of which each prepares an edit; the first one asks a question behind another tab (#573). */
function AskingViews() {
  const editing = useEditingActions();
  const [{ asking, other }] = useState(() => ({ asking: {}, other: {} }));
  const ends = useRef(new Map<string, () => void>());
  const during = (name: string, begin: () => () => void) => (
    <button
      type="button"
      onClick={() => {
        const end = ends.current.get(name);
        end?.();
        ends.current.delete(name);
        if (end === undefined) {
          ends.current.set(name, begin());
        }
      }}
    >
      {name}
    </button>
  );
  return (
    <>
      <MoveHarness />
      {during('The view prepares', () => editing.hold(asking))}
      {during('Another view prepares', () => editing.hold(other))}
      {during('The view asks out of sight', () =>
        editing.asksUnseen(asking, { viewId: 'asking', view: 'Asking' }),
      )}
    </>
  );
}

/** Closes the model's workbench and opens it again in one go, as the user does. */
function Reopen() {
  const [opened, setOpened] = useState(0);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpened((current) => current + 1);
        }}
      >
        Reopen
      </button>
      <WorkbenchProvider key={opened} access={OWNER} modelId={fixtures.MODEL_ID}>
        <MoveHarness />
      </WorkbenchProvider>
    </>
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('reading again what an edit changed, once the hand is still', () => {
  /** Counts the reads of the model and of the Layered View. */
  function countReads() {
    const reads = { model: 0, view: 0 };
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () => {
        reads.model += 1;
        return HttpResponse.json(fixtures.model);
      }),
      http.get(`*/api/models/${fixtures.MODEL_ID}/views/${LAYERED}`, () => {
        reads.view += 1;
        return HttpResponse.json(fixtures.views[LAYERED]);
      }),
    );
    return reads;
  }

  /** Counts, from now on until the test ends, the reads begun and the marks in the query cache. */
  function watchCache(client: QueryClient) {
    const seen = { fetched: 0, invalidated: 0 };
    onTestFinished(
      client.getQueryCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'fetch') {
          seen.fetched += 1;
        }
        if (event.type === 'updated' && event.action.type === 'invalidate') {
          seen.invalidated += 1;
        }
      }),
    );
    return seen;
  }

  /**
   * Counts, from now on until the test ends, the state updates that React is asked for outside a
   * transition and outside a priority that React has set itself (an event it dispatches, a
   * `flushSync`, a commit): React DOM's development build then asks `window.event` for the update's
   * priority (`requestUpdateLane`), also for a component that is gone (#415: after the test
   * environment is torn down, that is where a late update fails). The provider's late updates come
   * from the answers of its requests, so they are counted; an update in a transition would not be.
   * React's other uses of `window.event`, as a commit's passive effects, do not count. The control
   * test below shows that the count sees a state update at all.
   */
  function countStateUpdates() {
    const count = { updates: 0 };
    const own = Object.getOwnPropertyDescriptor(window, 'event');
    Object.defineProperty(window, 'event', {
      configurable: true,
      get() {
        if (new Error().stack?.includes('requestUpdateLane') === true) {
          count.updates += 1;
        }
        return undefined;
      },
    });
    onTestFinished(() => {
      if (own === undefined) {
        Reflect.deleteProperty(window, 'event');
      } else {
        Object.defineProperty(window, 'event', own);
      }
    });
    return count;
  }

  /** Holds the answers of the operations route until the test gives them. */
  function heldOperations() {
    const held: { requests: number; answer: (response: Response) => void } = {
      requests: 0,
      answer: () => undefined,
    };
    server.use(
      http.post(
        '*/api/models/:modelId/operations',
        () =>
          new Promise<Response>((resolve) => {
            held.requests += 1;
            held.answer = resolve;
          }),
      ),
    );
    return held;
  }

  it('reads the view alone again after a move, after a quiet moment', async () => {
    operationsRoute(HttpResponse.json(moveResult));
    const reads = countReads();
    renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    const before = { ...reads };
    fireEvent.click(button('Move'));
    // The answer comes at once; the read that only confirms the move waits for the quiet time.
    await pause(120);
    expect(reads.view).toBe(before.view);
    await waitFor(() => {
      expect(reads.view).toBe(before.view + 1);
    });
    await pause(100);
    expect(reads.model).toBe(before.model);
    // The model's last change came with the answer, without a read.
    expect(screen.getByRole('status', { name: 'last change' }).textContent).toBe(
      moveResult.lastChange?.at,
    );
  });

  it('starts a read of the model under way again, so that it cannot bring the state before the write over the last change', async () => {
    let moved = false;
    server.use(
      http.post('*/api/models/:modelId/operations', () => {
        moved = true;
        return HttpResponse.json(moveResult);
      }),
      http.get(`*/api/models/${fixtures.MODEL_ID}`, async () => {
        // A slow read: one that began before the write answers after it.
        await pause(300);
        return HttpResponse.json(
          moved ? { ...fixtures.model, lastChange: moveResult.lastChange } : fixtures.model,
        );
      }),
    );
    renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'model' }).textContent).not.toBe('');
    });
    fireEvent.click(button('Read the model'));
    await pause(50);
    fireEvent.click(button('Move'));
    await pause(800);
    expect(screen.getByRole('status', { name: 'last change' }).textContent).toBe(
      moveResult.lastChange?.at,
    );
  });

  it('reads the view at once after an undo, without the quiet moment after a gesture', async () => {
    operationsRoute(HttpResponse.json(moveResult), HttpResponse.json(moveResult));
    const reads = countReads();
    renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    fireEvent.click(button('Move'));
    await waitFor(() => {
      expect(reads.view).toBe(2);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo Move' }));
    await pause(120);
    expect(reads.view).toBe(3);
  });

  it('holds the reads while a gesture or a preparation is under way, until it is released', async () => {
    operationsRoute(HttpResponse.json(moveResult));
    const reads = countReads();
    renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    const before = reads.view;
    fireEvent.click(button('Hold'));
    fireEvent.click(button('Move'));
    await pause(600);
    expect(reads.view).toBe(before);
    fireEvent.click(button('Release'));
    await waitFor(() => {
      expect(reads.view).toBe(before + 1);
    });
  });

  it('lets the reads go that a view holds while it asks out of sight, and not those that another one holds (#573)', async () => {
    operationsRoute(...[1, 2, 3, 4].map(() => HttpResponse.json(moveResult)));
    const reads = countReads();
    renderHarness(<AskingViews />);
    await screen.findByText('Layered View');
    const before = reads.view;
    const quiet = CONFIRMING_READ_QUIET_MS + 200;
    const readOnceMore = async (times: number) => {
      await waitFor(() => {
        expect(reads.view).toBe(before + times);
      });
    };
    fireEvent.click(button('The view prepares'));
    fireEvent.click(button('Move'));
    await pause(quiet);
    expect(reads.view).toBe(before);
    // What was made before the question shows, and what is made after it.
    fireEvent.click(button('The view asks out of sight'));
    await readOnceMore(1);
    fireEvent.click(button('Move'));
    await readOnceMore(2);
    // The hand of the user in another view still holds them.
    fireEvent.click(button('Another view prepares'));
    fireEvent.click(button('Move'));
    await pause(quiet);
    expect(reads.view).toBe(before + 2);
    fireEvent.click(button('Another view prepares'));
    await readOnceMore(3);
    // In sight again, the view holds them until its edit is made.
    fireEvent.click(button('The view asks out of sight'));
    fireEvent.click(button('Move'));
    await pause(quiet);
    expect(reads.view).toBe(before + 3);
    fireEvent.click(button('The view prepares'));
    await readOnceMore(4);
  });

  it('leaves no timer behind when it ends with a confirming read pending: the read is marked stale, not read (#415)', async () => {
    operationsRoute(HttpResponse.json(moveResult));
    const reads = countReads();
    const { client, unmount } = renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    fireEvent.click(button('Hold'));
    fireEvent.click(button('Move'));
    await screen.findByRole('button', { name: 'Undo Move' });
    const viewKey = ['models', fixtures.MODEL_ID, 'views', LAYERED];
    expect(client.getQueryState(viewKey)?.isInvalidated).toBe(false);
    const before = { ...reads };
    const cache = watchCache(client);
    // The release starts the quiet time, and the model's editing closes within it.
    fireEvent.click(button('Release'));
    unmount();
    // What waited to be read is marked stale at the end, so that the view, which stays in the
    // cache, is read when the model opens again; no read begins for the closed workbench.
    expect(client.getQueryState(viewKey)?.isInvalidated).toBe(true);
    const marks = cache.invalidated;
    const updates = countStateUpdates();
    await pause(CONFIRMING_READ_QUIET_MS + 200);
    // After the quiet time, nothing: no timer fired, so no read was marked stale or made, and no
    // state was set.
    expect(cache).toEqual({ fetched: 0, invalidated: marks });
    expect(reads).toEqual(before);
    expect(updates.updates).toBe(0);
  });

  it('keeps the mark of the end over a read of the view under way as the workbench closes, which it cancels (#415)', async () => {
    operationsRoute(HttpResponse.json(moveResult));
    let slow = false;
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/views/${LAYERED}`, async () => {
        if (slow) {
          await pause(600);
        }
        return HttpResponse.json(fixtures.views[LAYERED]);
      }),
    );
    const { client, unmount } = renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    fireEvent.click(button('Hold'));
    fireEvent.click(button('Move'));
    await screen.findByRole('button', { name: 'Undo Move' });
    const viewKey = ['models', fixtures.MODEL_ID, 'views', LAYERED];
    // A read of the view is under way (a read on focus, say) as the workbench closes.
    slow = true;
    void client.refetchQueries({ queryKey: viewKey, exact: true });
    await waitFor(() => {
      expect(client.getQueryState(viewKey)?.fetchStatus).toBe('fetching');
    });
    fireEvent.click(button('Release'));
    unmount();
    expect(client.getQueryState(viewKey)).toMatchObject({
      isInvalidated: true,
      fetchStatus: 'idle',
    });
    // Its answer would have come by now; the mark stays, for the model opened again.
    await pause(CONFIRMING_READ_QUIET_MS + 800);
    expect(client.getQueryState(viewKey)).toMatchObject({
      isInvalidated: true,
      fetchStatus: 'idle',
    });
  });

  it('only marks what an edit answered after the end changed: nothing is read and no state is set (#415)', async () => {
    const held = heldOperations();
    const reads = countReads();
    const { client, unmount } = renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    fireEvent.click(button('Move'));
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    unmount();
    const viewKey = ['models', fixtures.MODEL_ID, 'views', LAYERED];
    expect(client.getQueryState(viewKey)?.isInvalidated).toBe(false);
    const before = { ...reads };
    const cache = watchCache(client);
    const updates = countStateUpdates();
    held.answer(HttpResponse.json(moveResult));
    await waitFor(() => {
      expect(client.getQueryState(viewKey)?.isInvalidated).toBe(true);
    });
    await pause(CONFIRMING_READ_QUIET_MS + 100);
    expect(cache.fetched).toBe(0);
    expect(reads).toEqual(before);
    expect(updates.updates).toBe(0);
  });

  it('keeps the mark of an edit answered after the end on a read of the model it started again, when that read is cancelled (#429)', async () => {
    const held = heldOperations();
    // The reads of the model are held, once `holding`, until the test lets them go.
    let holding = false;
    const heldReads: (() => void)[] = [];
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}`, async () => {
        if (holding) {
          await new Promise<void>((resolve) => heldReads.push(resolve));
        }
        return HttpResponse.json(fixtures.model);
      }),
    );
    const { client, unmount } = renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    const modelKey = ['models', fixtures.MODEL_ID];
    await waitFor(() => {
      expect(client.getQueryState(modelKey)?.status).toBe('success');
    });
    fireEvent.click(button('Rename Client'));
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    unmount();
    // What shows the model now, as a workbench opened again on it does, reads it as the rename is
    // answered.
    holding = true;
    const reader = new QueryObserver(client, modelQuery(fixtures.MODEL_ID));
    const leave = reader.subscribe(() => undefined);
    void reader.refetch();
    await waitFor(() => {
      expect(client.getQueryState(modelKey)?.fetchStatus).toBe('fetching');
    });
    // The answer starts that read again for its last change, and marks the model, which the
    // rename changed; then what shows the model goes before the read ends, which cancels it.
    held.answer(HttpResponse.json(recorded.renameResult));
    await waitFor(() => {
      expect(client.getQueryState(modelKey)?.isInvalidated).toBe(true);
    });
    leave();
    // The reads held answer only now, for nobody: the one started again was cancelled.
    holding = false;
    for (const release of heldReads) {
      release();
    }
    await pause(50);
    expect(client.getQueryState(modelKey)).toMatchObject({
      isInvalidated: true,
      fetchStatus: 'idle',
    });
  });

  it('loses no edit answered after the end to a read that outlived the workbench, as the model tree reads a folder again (#582)', async () => {
    const held = heldOperations();
    const actors = Object.values(fixtures.folders).find((each) =>
      each.items.some((item) => item.id === CLIENT),
    );
    if (actors === undefined) {
      throw new Error('The fixtures have no folder with Client');
    }
    // The folder answers as it was when its read began; from the second read on, once let go.
    let renamed = false;
    let reads = 0;
    const answers = gate();
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/tree/${actors.folder.id}`, async () => {
        const items = actors.items.map((item) =>
          renamed && item.id === CLIENT ? { ...item, name: 'Client (renamed)' } : item,
        );
        reads += 1;
        if (reads > 1) {
          await answers.passed;
        }
        return HttpResponse.json({ ...actors, items });
      }),
    );
    const { client, unmount } = renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    const folder = {
      ...folderQuery(fixtures.MODEL_ID, actors.folder.id),
      staleTime: FRESH_FOR_MS,
    };
    const names = async () => (await readQuery(client, folder)).items.map((item) => item.name);
    expect(await names()).toContain('Client');
    fireEvent.click(button('Rename Client'));
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    // The folder is read again after an edit before it, for the panel that shows it and the tree;
    // the workbench closes, so that the panel's read is cancelled and the tree reads it once more.
    const leave = new QueryObserver(client, folder).subscribe(() => undefined);
    void client.invalidateQueries({ queryKey: folder.queryKey });
    const tree = names();
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    leave();
    unmount();
    await waitFor(() => {
      expect(reads).toBe(3);
    });
    // The rename is answered while that read is under way, which began before it.
    renamed = true;
    held.answer(HttpResponse.json(recorded.renameResult));
    await waitFor(() => {
      expect(client.getQueryState(folder.queryKey)?.isInvalidated).toBe(true);
    });
    answers.open();
    await tree;
    // A workbench opened again reads the folder as the rename left it: that read was started again,
    // once, and nothing else is read.
    expect(await names()).toContain('Client (renamed)');
    expect(reads).toBe(4);
  });

  /**
   * Three moves, of which the first is under way, as the workbench closes and opens again on the
   * same model, whose reads are still fresh.
   */
  async function reopenedWithThreeMoves() {
    const held = heldOperations();
    const reads = countReads();
    const { client } = renderWithProviders(<Reopen />);
    await screen.findByText('Layered View');
    for (let move = 1; move <= 3; move++) {
      fireEvent.click(button('Move'));
    }
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
    /** Answers the three moves, one after the other; `between` runs before each, with its number. */
    const answerAll = async (between: (answer: number) => void) => {
      for (let answer = 1; answer <= 3; answer++) {
        await waitFor(() => {
          expect(held.requests).toBe(answer);
        });
        between(answer);
        held.answer(HttpResponse.json(moveResult));
      }
    };
    return { client, reads, answerAll };
  }

  it('reads once what a workbench opened again shows, after the last of the edits that waited as the first one closed (#582, #423)', async () => {
    const { client, reads, answerAll } = await reopenedWithThreeMoves();
    fireEvent.click(button('Reopen'));
    await screen.findByText('Layered View');
    const before = reads.view;
    const { queryKey } = viewQuery(fixtures.MODEL_ID, LAYERED);
    await answerAll((answer) => {
      // Marked from the first answer on, for what opens the view while the others wait.
      expect(client.getQueryState(queryKey)?.isInvalidated).toBe(answer > 1);
      expect(reads.view).toBe(before);
    });
    await waitFor(() => {
      expect(reads.view).toBe(before + 1);
    });
    await pause(50);
    expect(reads.view).toBe(before + 1);
    expect(client.getQueryState(queryKey)).toMatchObject({
      isInvalidated: false,
      fetchStatus: 'idle',
    });
  });

  it('starts a read under way in a workbench opened again once more, after the last of those edits and not after each (#582)', async () => {
    const { client, reads, answerAll } = await reopenedWithThreeMoves();
    // The view is being read as the edits are answered.
    const view = gate();
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/views/${LAYERED}`, async () => {
        reads.view += 1;
        await view.passed;
        return HttpResponse.json(fixtures.views[LAYERED]);
      }),
    );
    client.removeQueries({ queryKey: viewQuery(fixtures.MODEL_ID, LAYERED).queryKey });
    const before = reads.view;
    fireEvent.click(button('Reopen'));
    await waitFor(() => {
      expect(reads.view).toBe(before + 1);
    });
    await answerAll(() => {
      expect(reads.view).toBe(before + 1);
    });
    await waitFor(() => {
      expect(reads.view).toBe(before + 2);
    });
    view.open();
    await screen.findByText('Layered View');
    await pause(50);
    expect(reads.view).toBe(before + 2);
  });

  it('only marks the model after a refusal answered after the end: nothing is read, no notice and no state is set (#415)', async () => {
    const held = heldOperations();
    const reads = countReads();
    const { client, unmount } = renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    fireEvent.click(button('Move'));
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    unmount();
    const modelKey = ['models', fixtures.MODEL_ID];
    expect(client.getQueryState(modelKey)?.isInvalidated).toBe(false);
    const before = { ...reads };
    const cache = watchCache(client);
    const updates = countStateUpdates();
    // The model is not as it was read: the refusal asks for everything to be read again.
    held.answer(HttpResponse.json(recorded.conflictError, { status: 409 }));
    await waitFor(() => {
      expect(client.getQueryState(modelKey)?.isInvalidated).toBe(true);
    });
    await pause(CONFIRMING_READ_QUIET_MS + 100);
    expect(cache.fetched).toBe(0);
    expect(reads).toEqual(before);
    expect(updates.updates).toBe(0);
  });

  it('counts a state update asked of a component that is gone, the control of the count of state updates', async () => {
    const setter: { set?: (value: number) => void } = {};
    function Gone() {
      const [value, setValue] = useState(0);
      useEffect(() => {
        setter.set = setValue;
      }, []);
      return <output aria-label="gone">{value}</output>;
    }
    const { unmount } = renderWithProviders(<Gone />);
    await screen.findByRole('status', { name: 'gone' });
    unmount();
    const updates = countStateUpdates();
    // As the provider's late updates do: from the answer of a request, after the unmount.
    await Promise.resolve().then(() => {
      setter.set?.(1);
    });
    expect(setter.set).toBeDefined();
    expect(updates.updates).toBe(1);
  });

  it('reads at once what a workbench opened again shows, after a refusal answered after the end, as before it (#415)', async () => {
    const held = heldOperations();
    const reads = countReads();
    const { client } = renderWithProviders(<Reopen />);
    await screen.findByText('Layered View');
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    fireEvent.click(button('Move'));
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    // The reads are still fresh as the model opens again, as in the product: it reads nothing.
    client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
    fireEvent.click(button('Reopen'));
    await screen.findByText('Layered View');
    await pause(100);
    const before = { ...reads };
    // The first workbench's move is refused: the model is not as it was read.
    held.answer(HttpResponse.json(recorded.conflictError, { status: 409 }));
    await waitFor(() => {
      expect(reads).toEqual({ model: before.model + 1, view: before.view + 1 });
    });
    const modelKey = ['models', fixtures.MODEL_ID];
    await waitFor(() => {
      expect(client.getQueryState(modelKey)).toMatchObject({
        isInvalidated: false,
        fetchStatus: 'idle',
      });
    });
  });

  it('starts a read made outside a component under way again, as the model tree reads its folders, after a refusal answered after the end (#415)', async () => {
    const held = heldOperations();
    const folders = Object.entries(fixtures.folders).find(([, folder]) =>
      folder.items.some((item) => item.id === CLIENT),
    );
    if (folders === undefined) {
      throw new Error('The fixtures have no folder with Client');
    }
    const [folderId, folder] = folders;
    const renamedFolder = {
      ...folder,
      items: folder.items.map((item) =>
        item.id === CLIENT ? { ...item, name: 'Client (renamed)', text: 'Client (renamed)' } : item,
      ),
    };
    // The first read of the folder waits until the test answers it, with the folder as it was;
    // a read begun after the other change answers the folder after it.
    const folderReads: { count: number; answer: () => void } = {
      count: 0,
      answer: () => undefined,
    };
    let changed = false;
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/tree/${folderId}`, () => {
        folderReads.count += 1;
        if (folderReads.count > 1) {
          return HttpResponse.json(changed ? renamedFolder : folder);
        }
        return new Promise<Response>((resolve) => {
          folderReads.answer = () => {
            resolve(HttpResponse.json(folder));
          };
        });
      }),
    );
    const reads = countReads();
    const { client } = renderWithProviders(<Reopen />);
    await screen.findByText('Layered View');
    fireEvent.click(button('Move'));
    await waitFor(() => {
      expect(held.requests).toBe(1);
    });
    client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
    fireEvent.click(button('Reopen'));
    await screen.findByText('Layered View');
    // The workbench opened again reads a folder as its model tree does, outside a component, with
    // no observer; the read is under way as the first workbench's move is refused.
    const read = readQuery(client, {
      ...folderQuery(fixtures.MODEL_ID, folderId),
      staleTime: FRESH_FOR_MS,
    });
    await waitFor(() => {
      expect(folderReads.count).toBe(1);
    });
    const before = { ...reads };
    changed = true;
    held.answer(HttpResponse.json(recorded.conflictError, { status: 409 }));
    // The refusal reads the model again, which the workbench opened again shows.
    await waitFor(() => {
      expect(reads.model).toBe(before.model + 1);
    });
    // The read begun before the other change answers now, with the folder as it was.
    folderReads.answer();
    const items = (await read).items.map((item) => item.name);
    expect(items).toContain('Client (renamed)');
    expect(
      client
        .getQueryData(folderQuery(fixtures.MODEL_ID, folderId).queryKey)
        ?.items.map((item) => item.name),
    ).toContain('Client (renamed)');
  });

  it('still reads after an edit when the provider ends and begins again with its state, as Strict Mode and a hidden Activity make it', async () => {
    operationsRoute(HttpResponse.json(moveResult));
    const reads = countReads();
    /** Hides the editing and shows it again: its effects end and begin, its state stays. */
    function Toggle() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setShown((current) => !current);
            }}
          >
            Toggle
          </button>
          <Activity mode={shown ? 'visible' : 'hidden'}>
            <EditingProvider modelId={fixtures.MODEL_ID} canEdit>
              <MoveHarness />
            </EditingProvider>
          </Activity>
        </>
      );
    }
    const { client } = renderWithProviders(<Toggle />);
    await screen.findByText('Layered View');
    fireEvent.click(button('Toggle'));
    fireEvent.click(button('Toggle'));
    // The view shown again reads what went stale while it was hidden; then the edit.
    await waitFor(() => {
      expect(
        client.getQueryState(['models', fixtures.MODEL_ID, 'views', LAYERED])?.fetchStatus,
      ).toBe('idle');
    });
    const before = reads.view;
    fireEvent.click(button('Move'));
    await waitFor(() => {
      expect(reads.view).toBe(before + 1);
    });
  });

  it('reads at once what the screen lacks: the model after a rename, without a quiet moment', async () => {
    operationsRoute(HttpResponse.json(recorded.renameResult));
    const reads = countReads();
    renderHarness(<MoveHarness />);
    await screen.findByText('Layered View');
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    const before = { ...reads };
    fireEvent.click(button('Rename Client'));
    await waitFor(() => {
      expect(reads.model).toBe(before.model + 1);
    });
    // A rename can change the labels of every view: the view is read again too.
    await waitFor(() => {
      expect(reads.view).toBe(before.view + 1);
    });
  });
});
