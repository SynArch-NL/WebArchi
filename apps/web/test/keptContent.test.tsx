// @vitest-environment happy-dom

// What a panel of either shell shows when a later read of it fails (#596, `api/panelReads.ts`): what
// it read before, with the text being typed, the focus, the caret, and an open dialog, and one note
// that it may be out of date (`KeptContent.tsx`), for as long as no answer about its object comes. What
// waits till then is held by `keptWaits.test.tsx`, and for a field that is typed in by `leaving.test.tsx`.
// An answer about the object, and a first read that fails, show in place of the content. The places
// that follow the rule are held one by one in `keptPlaces.test.tsx`.

import { focusManager, onlineManager, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { READ_AGAIN_MS } from '../src/api/answeredAgain.ts';
import { OFFLINE, panelReads } from '../src/api/panelReads.ts';
import { conceptQuery } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { KeptContent, KeptControls, NotReadAgain, useKept } from '../src/KeptContent.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { ConceptDetails } from '../src/touch/ObjectDetails.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import {
  againButtons,
  expectUsable,
  failReads,
  failures,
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
import { gate } from './gate.ts';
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

/** The documentation could not be read again, and the keys have gone on from it to the note's button. */
async function atTheButton({ open, documentation }: (typeof SHELLS)[number]) {
  await open();
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: documentation });
  await settled();
  const answer = failReads(ofClient);
  await returnToWindow();
  const [button = document.body] = againButtons();
  act(() => {
    field.focus();
    button.focus();
  });
  expect(document.activeElement).toBe(button);
  return { field, button, answer };
}

/** Has the read of Client bring another documentation, at another version. */
const storedNow = (documentation: string) => {
  server.use(
    http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, () =>
      HttpResponse.json({ ...fixtures.concepts[CLIENT], documentation, version: 'v2' }),
    ),
  );
};

/** Watches the page for alerts that are inserted, each of which a screen reader reads out. */
function alertsAdded(): () => string[] {
  const added: string[] = [];
  const take = (records: readonly MutationRecord[]) => {
    for (const node of records.flatMap(({ addedNodes }) => [...addedNodes])) {
      if (node instanceof Element) {
        const alerts = [...node.querySelectorAll('[role="alert"]')];
        added.push(
          ...[...(node.matches('[role="alert"]') ? [node] : []), ...alerts].map(
            ({ textContent }) => textContent,
          ),
        );
      }
    }
  };
  const observer = new MutationObserver(take);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    take(observer.takeRecords());
    return added;
  };
}

describe.each(SHELLS)('a concept in $shell whose later read fails (#596)', (shell) => {
  it('keeps a text that is typed, says once that it may be out of date, and applies the text when the user goes on after it is read again', async () => {
    const sent = operations();
    const { field, goesOn } = await typing(shell);
    const answer = failReads(ofClient);
    await returnToWindow();
    goesOn();
    expect(field.readOnly).toBe(true);
    expect(notes()).toEqual([STARTING]);
    const alerts = screen.getAllByRole('alert').filter((each) => each.textContent !== '');
    expect(alerts).toHaveLength(1);
    expect(failures()).toEqual([]);

    // The next read that fails says nothing more: the same element stays, as a new one is announced
    // again. The answer after it takes the note away.
    const watched = alertsAdded();
    await returnToWindow();
    expect(notes()).toEqual([STARTING]);
    expect(alerts[0]?.isConnected).toBe(true);
    expect(watched()).toEqual([]);
    // It brings what someone else stored meanwhile, which the text was not typed over.
    storedNow('Theirs');
    answer();
    await returnToWindow();
    goesOn();
    expect(field.readOnly).toBe(false);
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

  it('is read again by the button of the note, once, and the text is typed on (#634)', async () => {
    const sent = operations();
    const { field, goesOn } = await typing(shell);
    const answer = failReads(ofClient);
    await returnToWindow();
    const [button = document.body] = againButtons();
    answer();
    const held = gate();
    const read: string[] = [];
    server.use(
      http.get('*/api/*', async ({ request }) => {
        read.push(new URL(request.url).pathname);
        await held.passed;
        return undefined;
      }),
    );
    // A press leaves the focus where it is, and so the field that is typed in.
    expect(fireEvent.mouseDown(button)).toBe(false);
    fireEvent.click(button);
    await waitFor(() => {
      expect(button.textContent).toBe('Reading…');
    });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    goesOn();
    expect(field.readOnly).toBe(true);
    held.open();
    await settled();
    goesOn();
    expect(field.readOnly).toBe(false);
    expect(notes()).toEqual([]);
    expect(sent).toEqual([]);
    // What had failed, and no other: each once.
    expect(read.every((path) => ofClient.test(path))).toBe(true);
    expect(read).toContain(`/api/models/${MODEL}/concepts/${CLIENT}`);
    expect(new Set(read).size).toBe(read.length);
  });

  it.each([
    { how: 'as the reads are answered', leaves: false },
    { how: 'as they are answered while another window has the focus', leaves: true },
  ])(
    'keeps the focus that the keys took to the button at the place of the note, $how (#634)',
    async ({ leaves }) => {
      const { field, button, answer } = await atTheButton(shell);
      const panel = button.parentElement?.parentElement;
      if (leaves) {
        // The page keeps its focused element then, and tells of a blur.
        fireEvent.blur(button);
        expect(document.activeElement).toBe(button);
      }
      answer();
      fireEvent.click(button);
      await settled();
      expect(notes()).toEqual([]);
      expect(button.isConnected).toBe(false);
      // Not a control, which a second Enter would press or type in.
      const place = screen.getByRole('group', { name: 'This has been read again.' });
      expect(document.activeElement).toBe(place);
      expect(place.parentElement).toBe(panel);
      expect(place.childNodes).toHaveLength(0);
      act(() => {
        field.focus();
      });
      expect(place.isConnected).toBe(false);
      expect(document.activeElement).toBe(field);
    },
  );

  it('leaves the focus where the user went after a press of the button (#634)', async () => {
    const { field, button, answer } = await atTheButton(shell);
    answer();
    const held = gate();
    server.use(
      http.get('*/api/*', async () => {
        await held.passed;
        return undefined;
      }),
    );
    fireEvent.click(button);
    act(() => {
      field.focus();
    });
    held.open();
    await settled();
    expect(notes()).toEqual([]);
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole('group', { name: 'This has been read again.' })).toBeNull();
  });

  it('shows what was read after an own edit that is not read yet, and the edit with the answer', async () => {
    const sent = operations();
    const { field } = await typing(shell);
    const answer = failReads(ofClient);
    fireEvent.blur(field);
    await settled();
    expect(sent).toMatchObject([{ type: 'setDocumentation', documentation: HALF }]);
    expect(notes()).toEqual([STARTING]);
    expect(field.value).toBe(fixtures.concepts[CLIENT]?.documentation);
    expect(field.readOnly).toBe(true);
    storedNow(HALF);
    answer();
    await returnToWindow();
    expect(notes()).toEqual([]);
    expect(field.value).toBe(HALF);
    expect(sent).toHaveLength(1);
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

  it('keeps New Multiple... with the keys that are chosen in it, which wait to be added', async () => {
    const sent = operations();
    await shell.open();
    await settled();
    shell.showProperties();
    fireEvent.click(await screen.findByRole('button', { name: 'New Multiple...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Multiple Properties' });
    const key = await within(dialog).findByRole<HTMLInputElement>('checkbox', { name: 'owner' });
    fireEvent.click(key);
    const add = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Add Selected' });
    const kept = () => {
      expect(key.isConnected).toBe(true);
      expect(key.checked).toBe(true);
      if (add.disabled) {
        expectUsable(['Cancel'], dialog);
      }
      expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveProperty(
        'disabled',
        false,
      );
      return { waits: add.disabled, says: within(dialog).queryAllByRole('alert').length };
    };
    expect(kept()).toEqual({ waits: false, says: 0 });
    // The dialog waits and says so for its keys as for the concept that it adds them to, once.
    for (const which of [/\/property-keys$/, ofClient, /./]) {
      const answer = failReads(which);
      await returnToWindow();
      expect(kept()).toEqual({ waits: true, says: 1 });
      expect(new Set(notes())).toEqual(new Set([STARTING]));
      answer();
      await returnToWindow();
      expect(kept()).toEqual({ waits: false, says: 0 });
      expect(notes()).toEqual([]);
    }
    fireEvent.click(add);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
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
    // Another refusal does not say that the object is gone, or not for the user.
    ...[400, 409, 414, 422].map((status) => ({
      answer: `a ${String(status)}`,
      fails: () => refused(status, 'Refused', 'Not like this'),
      message: 'Not like this',
    })),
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

  it('counts a read that the browser holds while it is offline as one without an answer, until it ends', () => {
    const data = {};
    const unanswered = (fetchStatus: 'fetching' | 'paused' | 'idle') =>
      panelReads({ data, error: null, fetchStatus }).unanswered;
    // Held for another reason, as before a second try while the window is away, it says nothing.
    expect(unanswered('paused')).toEqual([]);
    onlineManager.setOnline(false);
    try {
      expect(unanswered('idle')).toEqual([]);
      expect(unanswered('paused')).toEqual([OFFLINE]);
      expect(
        panelReads({ data: undefined, error: null, fetchStatus: 'paused' }).unanswered,
      ).toEqual([]);
    } finally {
      onlineManager.setOnline(true);
    }
    expect(unanswered('fetching')).toEqual([OFFLINE]);
    expect(unanswered('idle')).toEqual([]);
    expect(unanswered('fetching')).toEqual([]);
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

  it('shows the 404 of one of several objects also after its tab was away', async () => {
    const { client } = classic(conceptOf(CLIENT, 'Client'), conceptOf(CUSTOMER, 'Customer'));
    const open = async (name: string) => {
      fireEvent.click(await screen.findByRole('tab', { name }));
      await settled();
    };
    await open('Properties');
    expect(screen.getByRole('table')).toBeTruthy();
    const ofCustomer = new RegExp(`/concepts/${CUSTOMER}$`);
    const answer = failReads(ofCustomer, () => refused(404, 'ConceptNotFound', 'No concept 521'));
    await readAgain(client);
    answer();
    failReads(ofCustomer);
    await readAgain(client);
    const gone = () => {
      expect(failures()).toEqual(['The properties could not be read: No concept 521']);
      expect(screen.queryByRole('table')).toBeNull();
      expect(notes()).toEqual([]);
    };
    gone();
    await open('Main');
    await open('Properties');
    gone();
  });

  it('shows a 403 that another part of the screen was told while the panel did not show', async () => {
    /** The head of a sheet, which reads the concept whichever tab shows. */
    function Sheet() {
      const { data } = useQuery(conceptQuery(MODEL, CLIENT));
      const [details, setDetails] = useState(false);
      return (
        <>
          <h2>{data?.name}</h2>
          <button
            type="button"
            onClick={() => {
              setDetails(true);
            }}
          >
            Details
          </button>
          {details ? (
            <ConceptDetails
              modelId={MODEL}
              conceptId={CLIENT}
              canEdit
              onChoose={() => undefined}
              onOpenView={() => undefined}
            />
          ) : null}
        </>
      );
    }
    const { client } = renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit>
        <Sheet />
      </EditingProvider>,
    );
    await screen.findByRole('heading', { name: 'Client' });
    const answer = failReads(ofClient, () => refused(403, 'Forbidden', 'Not for you'));
    await readAgain(client);
    answer();
    const later = failReads(ofClient);
    await readAgain(client);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    await settled();
    expect(failures()).toEqual(['The details could not be read: Not for you']);
    expect(notes()).toEqual([]);
    expect(screen.queryByRole('textbox')).toBeNull();
    later();
    await readAgain(client);
    expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
  });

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
    { fails: 'only the read of the relations', which: /\/relations$/ },
    { fails: 'only the read of the views', which: /\/concepts\/\d+\/views$/ },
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
    { tab: 'Analysis', objects: [conceptOf(CLIENT, 'Client')] },
    {
      tab: 'Properties',
      objects: [conceptOf(CLIENT, 'Client'), conceptOf(CUSTOMER, 'Customer')],
    },
  ])(
    'is announced once in the tab $tab when the object shown fails last',
    async ({ tab, objects }) => {
      const { client } = classic(...objects);
      fireEvent.click(await screen.findByRole('tab', { name: tab }));
      await settled();
      const watched = alertsAdded();
      const last = gate();
      failReads(/\/concepts\//);
      server.use(
        http.get(`*/api/models/${MODEL}/concepts/${CLIENT}`, async () => {
          await last.passed;
          return undefined;
        }),
      );
      const reads = act(() => client.refetchQueries({ type: 'active' }));
      await waitFor(() => {
        expect(notes()).toEqual([STARTING]);
      });
      last.open();
      await reads;
      await settled();
      expect(notes()).toEqual([STARTING]);
      expect(watched()).toHaveLength(1);
    },
  );

  it('keeps its room free where the content scrolls, for the control with the focus', async () => {
    const box = (top: number, height: number) => () => new DOMRect(0, top, 100, height);
    const seen: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      seen.push(this);
    });
    vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(box(700, 55));
    const { client } = renderWithProviders(
      <div data-testid="scrolls" style={{ overflowY: 'auto' }}>
        <EditingProvider modelId={MODEL} canEdit>
          <ConceptDetails
            modelId={MODEL}
            conceptId={CLIENT}
            canEdit
            onChoose={() => undefined}
            onOpenView={() => undefined}
          />
        </EditingProvider>
      </div>,
    );
    const field = await screen.findByRole('textbox', { name: 'Documentation' });
    await settled();
    const { style } = screen.getByTestId('scrolls');
    /** The note comes and goes while the field has the focus at a height. */
    const through = async (top: number, byButton = false) => {
      field.getBoundingClientRect = box(top, 44);
      field.focus();
      seen.length = 0;
      const answer = failReads(ofClient);
      await readAgain(client);
      expect(style.scrollPaddingBottom).toBe('55px');
      if (byButton) {
        act(() => {
          againButtons()[0]?.focus();
        });
      }
      answer();
      await readAgain(client);
      expect(style.scrollPaddingBottom).toBe('');
      return [...seen];
    };
    try {
      // Above the note, and under it.
      expect(await through(600)).toEqual([]);
      expect(await through(690)).toEqual([field]);
      // And none is kept for a note that went while its button had the focus.
      await through(600, true);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it.each([
    { note: 'its own reads, and no other', dialog: false, again: [CUSTOMER] },
    { note: 'those of the panel under it too', dialog: true, again: [CLIENT, CUSTOMER] },
  ])('has read again $note (dialog: $dialog) (#634)', async ({ dialog, again }) => {
    function Both() {
      const under = panelReads(useQuery(conceptQuery(MODEL, CLIENT))).unanswered;
      const own = panelReads(useQuery(conceptQuery(MODEL, CUSTOMER))).unanswered;
      return (
        <KeptControls unanswered={under}>
          <NotReadAgain dialog={dialog} unanswered={own} />
        </KeptControls>
      );
    }
    const { client } = renderWithProviders(<Both />);
    await settled();
    failReads(/\/concepts\//);
    await readAgain(client);
    const read: string[] = [];
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) => {
        read.push(String(params.conceptId));
      }),
    );
    await pressReadAgain();
    expect(read.sort()).toEqual(again);
  });

  it('has no button while the browser is offline, which makes the read itself once it is back', () => {
    renderWithProviders(<NotReadAgain unanswered={[OFFLINE]} />);
    expect(notes()).toEqual(['The browser is offline.']);
    expect(againButtons()).toEqual([]);
    // The note takes the focus from nothing.
    expect(document.activeElement).toBe(document.body);
  });

  it('has none either when the browser goes offline after another failure, and keeps the focus', () => {
    renderWithProviders(<NotReadAgain unanswered={[new Error(STARTING)]} />);
    const [button] = againButtons();
    act(() => {
      button?.focus();
    });
    try {
      act(() => {
        onlineManager.setOnline(false);
      });
      expect(notes()).toEqual(['The browser is offline.']);
      expect(againButtons()).toEqual([]);
      expect(document.activeElement?.textContent).toContain('The browser is offline.');
      expect(document.activeElement).not.toBe(document.body);
    } finally {
      act(() => {
        onlineManager.setOnline(true);
      });
    }
    expect(notes()).toEqual([STARTING]);
    expect(againButtons()).toHaveLength(1);
  });

  it('stands for a part in it that reads for itself, and then every control in the panel waits', () => {
    const Waits = () => (
      <button disabled={useKept()} type="button">
        Edit
      </button>
    );
    const panel = (unanswered: readonly Error[]) => (
      <KeptContent unanswered={[]}>
        <Waits />
        <NotReadAgain unanswered={unanswered} />
      </KeptContent>
    );
    const { client, rerender } = renderWithProviders(panel([]));
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveProperty('disabled', false);
    rerender(
      <QueryClientProvider client={client}>{panel([new Error(STARTING)])}</QueryClientProvider>,
    );
    expect(notes()).toEqual([STARTING]);
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveProperty('disabled', true);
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
