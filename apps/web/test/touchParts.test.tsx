// @vitest-environment happy-dom

// The relations and the views of a concept in the sheets of the touch shell, each read while its part of
// the sheet is in sight (#307, `src/touch/inSight.ts`), as the classic shell reads them while its
// Analysis tab shows: nothing for a concept that is selected under a folded sheet, or that the user does
// not scroll down to.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '../src/api/queryClient.ts';
import { FRESH_FOR_MS, queryKeys } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { provideHandover, resetShell, switchShell } from '../src/shells/shell.ts';
import { ObjectSheet } from '../src/touch/ObjectSheet.tsx';
import { failReads, failures, notes, readAgain, settled, usable } from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { scrollAway } from './inSight.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
/** The business actor Client, and its figure in the Layered View. */
const CLIENT = '1337';
const CLIENT_FIGURE = '4071';
const RELATION = 'Assignment relation (Client - Insurant)';
const [RELATIONS, VIEWS] = ['Model Relations', 'Used in Views'];
const nothing = () => undefined;

useLayoutHeight(2000);
useFixtureServer();
/** The parts of a concept that were read, in turn. */
let read: string[] = [];
beforeEach(() => {
  read = [];
  window.localStorage.clear();
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId/:part', ({ params }) => {
      read.push(String(params.part));
    }),
  );
});
afterEach(() => {
  cleanup();
  scrollAway();
  vi.unstubAllGlobals();
  window.location.hash = '';
  resetShell();
});

/** Scrolls so that the parts under these headings are out of sight, and the others are in sight. */
const scrollFrom = (...headings: readonly (string | undefined)[]) => {
  scrollAway((part) => headings.includes(part.querySelector('h3')?.textContent));
};

const ofClient = () => (
  <EditingProvider modelId={MODEL} canEdit>
    <ObjectSheet
      modelId={MODEL}
      object={{ id: CLIENT, kind: 'element', type: 'BusinessActor', label: 'Client' }}
      made="client"
      canEdit
      viewOpen
      onClose={nothing}
      onGone={nothing}
      onChoose={nothing}
      onCopied={nothing}
      onAddToView={nothing}
      onOpenView={nothing}
      onViewsGone={nothing}
    />
  </EditingProvider>
);
const field = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' });
const changed = (client: QueryClient) =>
  act(() => client.invalidateQueries({ queryKey: queryKeys.model(MODEL) }));

describe('the relations and the views of a concept in the touch shell (#307)', () => {
  it('are not read under a folded sheet, and each once its part of the open sheet shows', async () => {
    scrollFrom(RELATIONS, VIEWS);
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    const restore = provideHandover(() => ({
      modelId: MODEL,
      viewId: LAYERED,
      selection: [CLIENT_FIGURE],
    }));
    switchShell('touch');
    restore();
    renderWithProviders(<App />);
    const sheet = await screen.findByRole('complementary', { name: 'Details' });
    // The sheet names the concept, whose own read it has.
    await waitFor(() => {
      expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe(
        'Client (Business Actor)',
      );
    });
    // Folded, the sheet shows none of them, wherever it was scrolled.
    scrollFrom();
    await settled();
    expect(read).toEqual([]);

    // Open, it shows the fields without them, until the user scrolls down.
    scrollFrom(RELATIONS, VIEWS);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show the details' }));
    expect((await field()).value).toBe('Client');
    await settled();
    expect(read).toEqual([]);

    scrollFrom(VIEWS);
    expect(await within(sheet).findByRole('button', { name: RELATION })).toBeTruthy();
    await settled();
    expect(read).toEqual(['relations']);
    expect(within(sheet).queryByRole('button', { name: 'Layered View' })).toBeNull();

    scrollFrom();
    expect(await within(sheet).findByRole('button', { name: 'Layered View' })).toBeTruthy();
    await settled();
    expect(read).toEqual(['relations', 'views']);
  });

  it('stay out of sight as they were read, and are read after a change once they show', async () => {
    const { client } = renderWithProviders(
      ofClient(),
      createQueryClient({ staleTime: FRESH_FOR_MS, retry: false }),
    );
    const relation = await screen.findByRole('button', { name: RELATION });
    await settled();
    scrollFrom(RELATIONS, VIEWS);
    read = [];
    await changed(client);
    await settled();
    expect(read).toEqual([]);
    expect(relation.isConnected).toBe(true);

    scrollFrom(VIEWS);
    await settled();
    expect(read).toEqual(['relations']);
    // And no more for a scroll alone.
    scrollFrom(RELATIONS, VIEWS);
    scrollFrom(VIEWS);
    await settled();
    expect(read).toEqual(['relations']);
  });

  it('hold the sheet while they could not be read again, and no longer once out of sight', async () => {
    const { client } = renderWithProviders(ofClient());
    const name = await field();
    await settled();
    const actions = screen.getByRole('toolbar', { name: 'Client' });
    const before = usable(actions);
    failReads(/\/concepts\/1337\/(relations|views)$/);
    await readAgain(client);
    expect(notes()).toEqual(['The app-api is starting']);
    expect(name.readOnly).toBe(true);
    expect(usable(actions).now).toEqual([]);

    scrollFrom(RELATIONS);
    await settled();
    expect(notes()).toHaveLength(1);

    scrollFrom(RELATIONS, VIEWS);
    await settled();
    expect(notes()).toEqual([]);
    expect(name.readOnly).toBe(false);
    expect(usable(actions)).toEqual(before);
  });

  it.each([
    { fails: RELATIONS, which: /\/1337\/relations$/, stays: 'Layered View' },
    { fails: VIEWS, which: /\/1337\/views$/, stays: RELATION },
  ])(
    'tell why $fails could not be read in that part alone, beside the fields',
    async ({ fails, which, stays }) => {
      failReads(which, () => refused(403, 'Forbidden', 'Not for you'));
      renderWithProviders(ofClient());
      expect(await screen.findByRole('button', { name: stays })).toBeTruthy();
      await settled();
      const part = screen.getByRole('heading', { name: fails }).closest('section');
      const said = 'The details could not be read: Not for you';
      expect(failures()).toEqual([said]);
      expect(part?.querySelector('[role="alert"]')?.textContent).toBe(said);
      expect((await field()).readOnly).toBe(false);
      expect(notes()).toEqual([]);
    },
  );
});
