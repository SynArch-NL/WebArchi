// @vitest-environment happy-dom

// A refusal of an edit of the view in the touch shell while `⊕`'s gesture has its picker or a
// question open (#457): the gesture is dropped as the edits that wait are, its picker or question
// closes, nothing is sent after the refusal, and the view is read again.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;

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

/** Shows the Layered View in the touch shell to an editor, and answers with its engine's SVG. */
async function showLayered() {
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role: 'editor', manage: false } }),
    ),
  );
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  renderWithProviders(<App />);
  let svg: SVGSVGElement | null = null;
  await waitFor(() => {
    svg = document.querySelector<SVGSVGElement>(`[data-view="${LAYERED}"] > div > svg`);
    expect(svg).not.toBeNull();
  });
  return svg as unknown as SVGSVGElement;
}

/** The point of the window on a figure's label, through the viewport of the view. */
function onFigure(svg: SVGSVGElement, text: string) {
  const figure = [...svg.querySelectorAll(':scope > g > g:first-child > g')].find(
    (node) => node.textContent === text,
  );
  const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  const viewport = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
    svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
  );
  const [dx, dy, k] = [1, 2, 3].map((index) => Number(viewport?.[index] ?? (index === 3 ? 1 : 0)));
  const model = { x: Number(place?.[1] ?? 0) + 20, y: Number(place?.[2] ?? 0) + 8 };
  return { clientX: model.x * (k ?? 1) + (dx ?? 0), clientY: model.y * (k ?? 1) + (dy ?? 0) };
}

/** The menu of a figure, opened by a right click of the mouse on it. */
async function menuOf(svg: SVGSVGElement, text: string) {
  const at = onFigure(svg, text);
  act(() => {
    svg.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 2, pointerType: 'mouse', ...at }),
    );
    svg.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...at }),
    );
  });
  return screen.findByRole('menu', { name: text });
}

/**
 * The app-api that holds the first edit until `refuse`, and then refuses it as a conflict; the
 * operations sent, and the reads of the view. An association exists already between Client and
 * Archisurance, and the picker's search finds the business actors.
 */
function heldEdit() {
  let refuse: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      if (sent.length === 1) {
        await held;
        return HttpResponse.json(
          { ...recorded.conflictError, message: 'the view has changed since it was read' },
          { status: 409 },
        );
      }
      const result: OperationResult = {
        dryRun: body.dryRun === true,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
      };
      return HttpResponse.json(result);
    }),
    http.get('*/api/models/:modelId/search', () =>
      HttpResponse.json(fixtures.searches['types=BusinessActor']),
    ),
    http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) =>
      HttpResponse.json({
        items:
          params.conceptId === '1337' || params.conceptId === '275'
            ? [
                {
                  relationship: {
                    id: 'existing-association',
                    kind: 'relationship',
                    type: 'AssociationRelationship',
                    name: '',
                    label: 'Association relation',
                    text: 'Association relation (Client - Archisurance)',
                    usedInViews: false,
                  },
                  source: {
                    id: '1337',
                    kind: 'element',
                    type: 'BusinessActor',
                    name: 'Client',
                    label: 'Client',
                  },
                  target: {
                    id: '275',
                    kind: 'element',
                    type: 'BusinessActor',
                    name: 'Archisurance',
                    label: 'Archisurance',
                  },
                  direction: params.conceptId === '1337' ? 'outgoing' : 'incoming',
                },
              ]
            : [],
      }),
    ),
  );
  const reads = { count: 0 };
  const count = ({ request }: { request: Request }) => {
    if (request.method === 'GET' && new URL(request.url).pathname.endsWith(`/views/${LAYERED}`)) {
      reads.count += 1;
    }
  };
  server.events.on('request:start', count);
  return {
    sent,
    reads,
    refuse: () => {
      refuse();
    },
    done: () => {
      server.events.removeListener('request:start', count);
    },
  };
}

const notices = () => screen.queryAllByRole('alert').map((each) => each.textContent);

/**
 * The view with Delete from View of Insurant held, the user's own edit, and `⊕`'s picker from
 * Client open.
 */
async function pickerWhileHeld() {
  const held = heldEdit();
  const svg = await showLayered();
  fireEvent.click(
    within(await menuOf(svg, 'Insurant')).getByRole('menuitem', { name: 'Delete from View' }),
  );
  await waitFor(() => {
    expect(held.sent.map((each) => each.operation.type)).toEqual(['delete']);
  });
  fireEvent.click(within(await menuOf(svg, 'Client')).getByRole('menuitem', { name: 'Connect…' }));
  const picker = await screen.findByRole('dialog', { name: 'Connect from Client' });
  return { held, picker };
}

/** Refuses the held edit, and says that the gesture was dropped after `closed`. */
async function refuseAndDrop(held: ReturnType<typeof heldEdit>, closed: () => void) {
  const readsBefore = held.reads.count;
  held.refuse();
  await waitFor(closed);
  await waitFor(() => {
    expect(notices()).toContainEqual(
      expect.stringContaining('The edit of this view after it was not done either.'),
    );
  });
  // The view is read again: nothing of the gesture holds the reads.
  await waitFor(() => {
    expect(held.reads.count).toBeGreaterThan(readsBefore);
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(held.sent.map((each) => each.operation.type)).toEqual(['delete']);
}

describe("a refusal while `⊕`'s gesture is open in the touch shell (#457)", () => {
  it('closes the picker', async () => {
    const { held } = await pickerWhileHeld();
    try {
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });

  it('counts no picker that the user closed before the refusal', async () => {
    const { held, picker } = await pickerWhileHeld();
    try {
      fireEvent.click(within(picker).getByRole('button', { name: 'Close' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Connect from Client' })).toBeNull();
      });
      held.refuse();
      await waitFor(() => {
        expect(notices()).toContainEqual(expect.stringContaining('Delete from View'));
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(notices()).not.toContainEqual(
        expect.stringContaining('The edit of this view after it was not done either.'),
      );
    } finally {
      held.done();
    }
  });

  it('closes the question of the relationship, and makes nothing', async () => {
    const { held, picker } = await pickerWhileHeld();
    try {
      fireEvent.change(within(picker).getByRole('searchbox'), {
        target: { value: 'Archisurance' },
      });
      fireEvent.click(
        await within(picker).findByRole('button', {
          name: 'Archisurance, Business Actor, in this view',
        }),
      );
      expect(
        await screen.findByRole('dialog', { name: 'Connect Client to Archisurance' }),
      ).toBeTruthy();
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'Connect Client to Archisurance' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });

  it("closes Archi's New Connection question, and writes nothing", async () => {
    const { held, picker } = await pickerWhileHeld();
    try {
      fireEvent.change(within(picker).getByRole('searchbox'), {
        target: { value: 'Archisurance' },
      });
      fireEvent.click(
        await within(picker).findByRole('button', {
          name: 'Archisurance, Business Actor, in this view',
        }),
      );
      const choice = await screen.findByRole('dialog', { name: 'Connect Client to Archisurance' });
      fireEvent.click(within(choice).getByRole('button', { name: 'Associated to' }));
      expect(await screen.findByRole('dialog', { name: 'New Connection' })).toBeTruthy();
      await refuseAndDrop(held, () => {
        expect(screen.queryByRole('dialog', { name: 'New Connection' })).toBeNull();
      });
    } finally {
      held.done();
    }
  });
});
