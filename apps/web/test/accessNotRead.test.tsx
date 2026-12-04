// @vitest-environment happy-dom

// Until the model's access is read, nothing may be changed (#328): the open model of both shells
// refuses an edit without sending it, and the touch shell, which shows its bar while the model is
// read, offers no edit there. The same holds when the read of the model fails. The view's engine
// has no test of this: both shells show a view only once the model is read, so the engine is
// never mounted without the access.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { useEditingActions } from '../src/editing/EditingContext.tsx';
import { Notices } from '../src/editing/EditingControls.tsx';
import { OpenModel } from '../src/model/OpenModel.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const READ_ONLY = 'You may read this model, not change it.';

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
});

/** The read of the model waits until `answer` is called, and is then answered for an owner. */
function heldModel() {
  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  server.use(
    http.get(`*/api/models/${MODEL}`, async () => {
      await held;
      return HttpResponse.json({ ...fixtures.model, access: { role: 'owner', manage: true } });
    }),
  );
  return answer;
}

/** The read of the model fails, in a way that is no loss of access. */
function failedModel() {
  server.use(http.get(`*/api/models/${MODEL}`, () => refused(500, 'Failure', 'No answer')));
}

/** Keeps the operations sent, and answers them as made. */
function sentOperations() {
  const sent: unknown[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as { operation: unknown };
      sent.push(body);
      return HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
      });
    }),
  );
  return sent;
}

function Rename() {
  const editing = useEditingActions();
  return (
    <button
      type="button"
      onClick={() => {
        void editing.run('Rename', {
          type: 'rename',
          target: { kind: 'concept', id: '1337' },
          name: 'x',
          expected: 'v',
        });
      }}
    >
      Rename
    </button>
  );
}

describe('the open model before its access is read', () => {
  it('sends no edit while the model is read, and sends it once the access is read', async () => {
    const answer = heldModel();
    const sent = sentOperations();
    const { client } = renderWithProviders(
      <OpenModel modelId={MODEL}>
        <Rename />
        <Notices />
      </OpenModel>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect((await screen.findByText(READ_ONLY)).textContent).toBe(READ_ONLY);
    expect(sent).toEqual([]);
    answer();
    await waitFor(() => {
      expect(client.getQueryState(['models', MODEL])?.status).toBe('success');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
  });

  it('sends no edit when the read of the model fails', async () => {
    failedModel();
    const sent = sentOperations();
    const { client } = renderWithProviders(
      <OpenModel modelId={MODEL}>
        <Rename />
        <Notices />
      </OpenModel>,
    );
    await waitFor(() => {
      expect(client.getQueryState(['models', MODEL])?.status).toBe('error');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect((await screen.findByText(READ_ONLY)).textContent).toBe(READ_ONLY);
    expect(sent).toEqual([]);
  });
});

describe('the touch shell before the access of its model is read', () => {
  // What an editor has in `⋯`, and the last one what an owner has.
  const EDITS = [
    'Properties Manager…',
    'Specializations Manager…',
    'Import Another Model…',
    'Save As Template…',
  ];
  const offered = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menu = await screen.findByRole('menu');

    const items = within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    return {
      tools: EDITS.filter((each) => items.includes(each)),
      newElement: screen.queryByRole('button', { name: 'New Element' }) !== null,
    };
  };

  it('offers no edit while the model is read, and the edits once the access is read', async () => {
    const answer = heldModel();
    // With a view in the route: without one the view picker lies over the bar.
    window.location.hash = `#/models/${MODEL}/views/4056`;
    switchShell('touch');
    const { client } = renderWithProviders(<App />);
    await screen.findByRole('button', { name: 'More' });
    expect(await offered()).toEqual({ tools: [], newElement: false });
    answer();
    await waitFor(() => {
      expect(client.getQueryState(['models', MODEL])?.status).toBe('success');
    });
    expect(await offered()).toEqual({ tools: EDITS, newElement: true });
  });

  it('offers no edit when the read of the model fails', async () => {
    failedModel();
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('No answer');
    expect(await offered()).toEqual({ tools: [], newElement: false });
  });
});
