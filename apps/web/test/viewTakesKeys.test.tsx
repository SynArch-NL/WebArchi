// @vitest-environment happy-dom

// A press on a view gives it the focus, in both shells and with every pointer, so that the keys of the
// view work after it (#686): F2, Delete, the arrows, and the space bar, which the engine hears on the
// view's element. A key goes to what has the focus here, as in a browser. And a scroll goes on over the
// touch shell's action bar, which moves with the view. The focus itself, and the ring
// that the view does not get, are in `focusMoves.test.ts`; that a field beside the view applies its text
// is in `labelEditorEnds.test.tsx`; and what the space bar and a scroll do in a browser is in the GUI flows
// `views.spec.ts` and `touch-shell-views.spec.ts`.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
/** The figure of Client. */
const CLIENT = '4071';

useLayoutHeight(4000);
useFixtureServer();

let sent: Operation[];
beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
  sent = [];
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role: 'editor', manage: false } }),
    ),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
    }),
  );
});
afterEach(async () => {
  cleanup();
  await readsSettled();
  vi.unstubAllGlobals();
  resetShell();
});

const view = () => {
  const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
  const svg = host?.querySelector<SVGSVGElement>('svg');
  if (host == null || svg == null) {
    throw new Error('The view does not show yet');
  }
  return { host, svg };
};
/** The window's point in the figure of Client. */
function onClient() {
  const { svg } = view();
  const figure = svg.querySelector(`[data-id="${CLIENT}"]`)?.getAttribute('transform') ?? '';
  const shown = svg.querySelector(':scope > g')?.getAttribute('transform') ?? '';
  const [x = 0, y = 0] = (figure.match(/-?[\d.]+/g) ?? []).map(Number);
  const [left = 0, top = 0, k = 1] = (shown.match(/-?[\d.]+/g) ?? []).map(Number);
  return { clientX: (x + 20) * k + left, clientY: (y + 8) * k + top };
}
/** A pointer goes down and up again on the view; the diagram keeps the browser from the rest. */
function press(pointerType: string, button = 0) {
  const { svg } = view();
  const init = { bubbles: true, pointerId: 1, pointerType, button, ...onClient() };
  act(() => {
    svg.dispatchEvent(new PointerEvent('pointerdown', init));
    svg.dispatchEvent(new PointerEvent('pointerup', init));
  });
}
/** A key goes to what has the focus. */
const key = (init: KeyboardEventInit) =>
  fireEvent.keyDown(document.activeElement ?? document, init);

describe.each(['touch', 'classic'] as const)(
  'a press on a view of the %s shell (#686)',
  (shell) => {
    beforeEach(async () => {
      window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
      switchShell(shell);
      renderWithProviders(<App />);
      await waitFor(() => {
        expect(view().svg.querySelector(`[data-id="${CLIENT}"]`)).not.toBeNull();
      });
      await readsSettled();
      expect(view().host.contains(document.activeElement)).toBe(false);
    });

    it.each(['mouse', 'touch', 'pen'])(
      'gives it the focus, without a ring, for a %s',
      (pointer) => {
        press(pointer);
        expect(document.activeElement).toBe(view().host);
        expect(view().host.dataset.focusFromPress).toBe('');
      },
    );

    it('lets F2 rename what it selected', async () => {
      press('mouse');
      key({ key: 'F2' });
      const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Label' });
      expect(field.value).toBe('Client');
    });

    it('lets Delete take what it selected from the view', async () => {
      press('mouse');
      key({ key: 'Delete' });
      await waitFor(() => {
        expect(sent).toMatchObject([
          { type: 'delete', targets: [{ target: { kind: 'component', id: CLIENT } }] },
        ]);
      });
    });

    it('lets the space bar show the hand of a move of the view, and scroll no page', () => {
      press('mouse');
      // Not prevented is what `fireEvent` answers.
      expect(key({ key: ' ' })).toBe(false);
      expect(view().svg.style.cursor).toBe('grab');
      fireEvent.keyUp(document.activeElement ?? document, { key: ' ' });
      expect(view().svg.style.cursor).toBe('');
    });
  },
);

it('a scroll over the action bar of the touch shell moves the view, which brings the bar along (#686)', async () => {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  renderWithProviders(<App />);
  await waitFor(() => {
    expect(view().svg.querySelector(`[data-id="${CLIENT}"]`)).not.toBeNull();
  });
  await readsSettled();
  press('mouse');
  const bar = await screen.findByRole('toolbar', { name: 'Actions of Client' });
  const before = onClient();
  expect(fireEvent.wheel(within(bar).getByRole('button', { name: 'Rename' }), { deltaY: 40 })).toBe(
    false,
  );
  expect(onClient()).toEqual({ clientX: before.clientX, clientY: before.clientY - 40 });
});
