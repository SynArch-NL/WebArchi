// @vitest-environment happy-dom

// What a panel of either shell shows when a later read of it fails (#596, `api/panelReads.ts`): what
// it read before, with the text being typed, the focus, the caret, and an open dialog, and one note
// that it may be out of date (`KeptContent.tsx`), for as long as no answer about its object comes.
// An answer about the object, and a first read that fails, show in place of the content. The places
// that follow the rule are held one by one in `keptPlaces.test.tsx`.

import { focusManager, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { READ_AGAIN_MS } from '../src/api/answeredAgain.ts';
import { panelReads } from '../src/api/panelReads.ts';
import { conceptQuery } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { KeptContent, NotReadAgain } from '../src/KeptContent.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { ConceptDetails } from '../src/touch/ObjectDetails.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import { failReads, failures, NO_ANSWERS, notes, readAgain, settled } from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const CLIENT = '1337';
const HALF = 'Half a sentence';
const STARTING = 'The app-api is starting';

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  server.use(
    http.get('*/api/models/:modelId/property-keys', () =>
      HttpResponse.json({ keys: ['owner', 'priority'] }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
  window.location.hash = '';
  window.localStorage.clear();
  resetShell();
});

/** Leaves the window and returns to it, which reads again what the screens show. */
async function returnToWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settled();
}

/** Holds the clock of the reads that repeat themselves, and answers how to let it run. */
function holdClock() {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  return async (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
    await settled();
  };
}

/** Keeps the operations that are sent, and answers each as made. */
function operations() {
  const sent: OperationRequest['operation'][] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
    }),
  );
  return sent;
}

const treeRow = async (title: string) => {
  const row = await waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
      (each) => each.title === title,
    );
    if (found === undefined) {
      throw new Error(`No tree row ${title}`);
    }
    return found;
  });
  return row;
};

const app = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

/** Each shell with Client shown in its fields, and what makes the user go to something else. */
const SHELLS = [
  {
    shell: 'the workbench',
    documentation: 'Documentation:',
    open: async () => {
      window.localStorage.setItem('webarchi.shell', 'classic');
      resetShell();
      window.location.hash = `#/models/${MODEL}`;
      app();
      fireEvent.doubleClick(await treeRow('Business'));
      fireEvent.doubleClick(await treeRow('Actors'));
      fireEvent.click(await treeRow('Client'));
    },
    goOn: async () => {
      fireEvent.click(await treeRow('Customer'));
    },
    /** The sheet's own tab, after the panel's of the same name. */
    showProperties: () => {
      const [, tab] = screen.getAllByRole('tab', { name: 'Properties' });
      fireEvent.click(tab ?? document.body);
    },
  },
  {
    shell: 'the touch shell',
    documentation: 'Documentation',
    open: async () => {
      switchShell('touch');
      window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
      app();
      await waitFor(() => {
        expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
      const folders = await screen.findByRole('dialog', { name: 'Folders' });
      fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
      fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
      fireEvent.click(await within(folders).findByRole('button', { name: /^Client/ }));
      await screen.findByRole('dialog', { name: /^Client/ });
    },
    goOn: () => {
      const sheet = screen.getByRole('dialog', { name: /^Client/ });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
      return Promise.resolve();
    },
    showProperties: () => undefined,
  },
] as const;

/** A text being typed in the documentation of Client, with the caret after its first word. */
async function typing({ open, documentation }: (typeof SHELLS)[number]) {
  await open();
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: documentation });
  await settled();
  field.focus();
  fireEvent.input(field, { target: { value: HALF } });
  field.setSelectionRange(4, 4);
  const goesOn = () => {
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe(HALF);
    expect([field.selectionStart, field.selectionEnd]).toEqual([4, 4]);
  };
  goesOn();
  return { field, goesOn };
}

const ofClient = new RegExp(`/concepts/${CLIENT}(/|$)`);

describe.each(SHELLS)('a concept in $shell whose later read fails (#596)', (shell) => {
  it('keeps a text that is typed, says once that it may be out of date, and applies the text when the user goes on', async () => {
    const sent = operations();
    const { goesOn } = await typing(shell);
    const answer = failReads(ofClient);
    await returnToWindow();
    goesOn();
    expect(notes()).toEqual([STARTING]);
    const alerts = screen.getAllByRole('alert').filter((each) => each.textContent !== '');
    expect(alerts).toHaveLength(1);
    expect(failures()).toEqual([]);

    // The next read that fails says nothing more, and the answer after it takes the note away.
    await returnToWindow();
    expect(notes()).toEqual([STARTING]);
    answer();
    await returnToWindow();
    goesOn();
    expect(notes()).toEqual([]);
    expect(sent).toEqual([]);

    await shell.goOn();
    await settled();
    expect(sent).toMatchObject([
      {
        type: 'setDocumentation',
        documentation: HALF,
        target: { kind: 'concept', id: CLIENT },
        expected: fixtures.concepts[CLIENT]?.version,
      },
    ]);
  });

  it('is read again with the open model once that is answered, and not by itself', async () => {
    const { goesOn } = await typing(shell);
    const pass = holdClock();
    let reads = 0;
    const count = ({ request }: { request: Request }) => {
      reads += ofClient.test(new URL(request.url).pathname) ? 1 : 0;
    };
    server.events.on('request:start', count);
    try {
      const answer = failReads(new RegExp(`/models/${MODEL}(/concepts/.*)?$`));
      await returnToWindow();
      goesOn();
      expect(notes()).toEqual([STARTING]);
      // The shell tells of the model itself.
      expect(failures()).toEqual([`The model could not be read again: ${STARTING}`]);
      reads = 0;
      await pass(3 * READ_AGAIN_MS);
      expect(reads).toBe(0);
      answer();
      await pass(READ_AGAIN_MS);
      expect(reads).toBeGreaterThan(0);
    } finally {
      server.events.removeListener('request:start', count);
    }
    goesOn();
    expect(notes()).toEqual([]);
    expect(failures()).toEqual([]);
  });

  it('keeps New Multiple... with the keys that are chosen in it', async () => {
    await shell.open();
    await settled();
    shell.showProperties();
    fireEvent.click(await screen.findByRole('button', { name: 'New Multiple...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Multiple Properties' });
    const key = await within(dialog).findByRole<HTMLInputElement>('checkbox', { name: 'owner' });
    fireEvent.click(key);
    const answer = failReads(/./);
    await returnToWindow();
    expect(key.isConnected).toBe(true);
    expect(key.checked).toBe(true);
    answer();
    await returnToWindow();
    expect(notes()).toEqual([]);
    expect(key.isConnected).toBe(true);
    expect(key.checked).toBe(true);
  });

  it('gives way to an answer that the concept is gone, and nothing of the text is sent', async () => {
    const sent = operations();
    const { field } = await typing(shell);
    failReads(ofClient, () => refused(404, 'ConceptNotFound', 'No concept 1337'));
    await returnToWindow();
    expect(field.isConnected).toBe(false);
    expect(notes()).toEqual([]);
    // The sheet of the touch shell goes with its object.
    expect(failures()).toEqual(
      shell.shell === 'the workbench' ? ['The properties could not be read: No concept 1337'] : [],
    );
    expect(sent).toEqual([]);
  });
});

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
const conceptOf = (id: string, label: string): Selected => ({
  id,
  kind: 'element',
  type: 'BusinessActor',
  label,
});
const CUSTOMER = '521';
/** Client alone, or with Customer after it, in the classic panel. */
function classic(...selection: readonly Selected[]) {
  const rendered = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      <Choose selection={selection} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  return rendered;
}
const touch = () =>
  renderWithProviders(
    <EditingProvider modelId={MODEL} canEdit>
      <ConceptDetails
        modelId={MODEL}
        conceptId={CLIENT}
        canEdit
        onChoose={() => undefined}
        onOpenView={() => undefined}
      />
    </EditingProvider>,
  );

describe('what a later read gets (#596)', () => {
  it.each([
    ...NO_ANSWERS,
    {
      // The session's own (session.ts), which takes the screens away where there is one.
      answer: 'a 401',
      fails: () => refused(401, 'Unauthenticated', 'Sign in first'),
      message: 'Sign in first',
    },
  ])('keeps the content with its message after $answer', async ({ fails, message }) => {
    const { client } = classic(conceptOf(CLIENT, 'Client'));
    const field = await screen.findByRole('textbox', { name: 'Name:' });
    failReads(ofClient, fails);
    await readAgain(client);
    expect(field.isConnected).toBe(true);
    expect(notes()).toEqual([expect.stringMatching(message)]);
    expect(failures()).toEqual([]);
  });

  it.each([
    { status: 403, code: 'Forbidden', message: 'Not for you' },
    { status: 404, code: 'ConceptNotFound', message: 'No concept 1337' },
  ])(
    'shows a $status in place of the content, also when the read after it gets no answer',
    async ({ status, code, message }) => {
      const { client } = classic(conceptOf(CLIENT, 'Client'));
      const field = await screen.findByRole('textbox', { name: 'Name:' });
      let answer = failReads(ofClient, () => refused(status, code, message));
      await readAgain(client);
      expect(field.isConnected).toBe(false);
      const said = [`The properties could not be read: ${message}`];
      expect(failures()).toEqual(said);
      answer();
      answer = failReads(ofClient);
      await readAgain(client);
      expect(failures()).toEqual(said);
      expect(notes()).toEqual([]);
      expect(screen.queryByRole('textbox')).toBeNull();

      // Answered with the same content as before, which then counts as read again.
      answer();
      await readAgain(client);
      await screen.findByRole('textbox', { name: 'Name:' });
      expect(failures()).toEqual([]);
      failReads(ofClient);
      await readAgain(client);
      await screen.findByRole('textbox', { name: 'Name:' });
      expect(notes()).toEqual([STARTING]);
    },
  );

  it.each([
    { shell: 'the classic panel', show: () => classic(conceptOf(CLIENT, 'Client')) },
    { shell: "the touch shell's details", show: touch },
  ])(
    'shows the failure of a first read in $shell, and the content once it is answered',
    async ({ show }) => {
      const answer = failReads(ofClient);
      const { client } = show();
      await settled();
      expect(failures()).toEqual([
        expect.stringMatching(/could not be read: The app-api is starting$/),
      ]);
      expect(notes()).toEqual([]);
      expect(screen.queryByRole('textbox')).toBeNull();
      answer();
      await readAgain(client);
      expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
      expect(failures()).toEqual([]);
    },
  );
});

describe('the note of a panel (#596)', () => {
  it.each([
    { fails: 'every read', which: /./ },
    { fails: 'only a read in it', which: /\/relations$/ },
  ])('stands once in a panel of several reads when $fails fails', async ({ which }) => {
    const { client } = classic(conceptOf(CLIENT, 'Client'));
    fireEvent.click(await screen.findByRole('tab', { name: 'Analysis' }));
    await settled();
    failReads(which);
    await readAgain(client);
    expect(notes()).toEqual([STARTING]);
    cleanup();
    server.resetHandlers();

    const { client: touchClient } = touch();
    await settled();
    failReads(which);
    await readAgain(touchClient);
    expect(notes()).toEqual([STARTING]);
  });

  it.each([
    { fails: 'the object shown', which: ofClient },
    { fails: 'another one', which: new RegExp(`/concepts/${CUSTOMER}$`) },
    { fails: 'all of them', which: /\/concepts\// },
  ])('stands once for the properties of several objects when $fails fails', async ({ which }) => {
    const { client } = classic(conceptOf(CLIENT, 'Client'), conceptOf(CUSTOMER, 'Customer'));
    fireEvent.click(await screen.findByRole('tab', { name: 'Properties' }));
    const table = await screen.findByRole('table');
    failReads(which);
    await readAgain(client);
    expect(table.isConnected).toBe(true);
    expect(notes()).toEqual([STARTING]);
  });

  it.each([
    { where: 'not again in what lies in it', dialog: false, expected: [STARTING] },
    { where: 'again in a dialog that it opened', dialog: true, expected: [STARTING, STARTING] },
  ])('stands $where', async ({ dialog, expected }) => {
    function Panel() {
      const { failed, unanswered } = panelReads(useQuery(conceptQuery(MODEL, CLIENT)));
      return failed === undefined ? (
        <KeptContent unanswered={unanswered}>
          <NotReadAgain dialog={dialog} unanswered={unanswered} />
        </KeptContent>
      ) : null;
    }
    const { client } = renderWithProviders(<Panel />);
    await settled();
    failReads(ofClient);
    await readAgain(client);
    expect(notes()).toEqual(expected);
  });
});
