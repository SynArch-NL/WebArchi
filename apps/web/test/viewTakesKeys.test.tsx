// @vitest-environment happy-dom

// A press on a view gives it the focus, in both shells and with every pointer, so that the keys of the
// view work after it (#686): F2, Delete, the arrows, and the space bar, which the engine hears on the
// view's element. A key goes to what has the focus here, as in a browser. A press with the space bar held
// only moves the view: it says not where a paste goes, and the Format Painter leaves it alone. And a scroll
// goes on over what moves with the view: the touch shell's action bar, and the editor of a label.
//
// The ring that the view does not get is here for a menu that gives the focus back, and its rule in
// `focusMoves.test.ts`; that a field beside the view applies its text is in `labelEditorEnds.test.tsx`; and
// what the space bar and a scroll do in a browser is in the GUI flows `views.spec.ts` and
// `touch-shell.spec.ts`.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { clearCopy, holdCopy } from '../src/views/clipboard.ts';
import { painterSourceOf, setPainterSource } from '../src/views/formatPainter.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
/** The figures of Client, and of Insurant beside it. */
const CLIENT = '4071';
const INSURANT = '4072';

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
  clearCopy();
  setPainterSource(undefined);
});

const view = () => {
  const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
  const svg = host?.querySelector<SVGSVGElement>('svg');
  if (host == null || svg == null) {
    throw new Error('The view does not show yet');
  }
  return { host, svg };
};
/** The window's point in a figure, that of Client if not told, 20 and 8 from its top left. */
function onFigure(id = CLIENT) {
  const { svg } = view();
  const figure = svg.querySelector(`[data-id="${id}"]`)?.getAttribute('transform') ?? '';
  const shown = svg.querySelector(':scope > g')?.getAttribute('transform') ?? '';
  const [x = 0, y = 0] = (figure.match(/-?[\d.]+/g) ?? []).map(Number);
  const [left = 0, top = 0, k = 1] = (shown.match(/-?[\d.]+/g) ?? []).map(Number);
  return { clientX: (x + 20) * k + left, clientY: (y + 8) * k + top };
}
/** A pointer goes down and up again on the view; the diagram keeps the browser from the rest. */
function press(pointerType: string, button = 0, at = onFigure()) {
  const { svg } = view();
  const init = { bubbles: true, pointerId: 1, pointerType, button, ...at };
  act(() => {
    svg.dispatchEvent(new PointerEvent('pointerdown', init));
    svg.dispatchEvent(new PointerEvent('pointerup', init));
  });
}
/** A key goes to what has the focus. */
const key = (init: KeyboardEventInit) =>
  fireEvent.keyDown(document.activeElement ?? document, init);
/** Something is done with the space bar held, which the view hears. */
function withSpace(done: () => void) {
  expect(document.activeElement).toBe(view().host);
  key({ key: ' ' });
  done();
  fireEvent.keyUp(view().host, { key: ' ' });
}
/** Shows the Layered View in a shell. */
async function showIn(shell: 'touch' | 'classic') {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell(shell);
  renderWithProviders(<App />);
  await waitFor(() => {
    expect(view().svg.querySelector(`[data-id="${CLIENT}"]`)).not.toBeNull();
  });
  await readsSettled();
}

describe.each(['touch', 'classic'] as const)(
  'a press on a view of the %s shell (#686)',
  (shell) => {
    beforeEach(async () => {
      await showIn(shell);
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

    it.each(['Enter', 'Escape'])(
      'has the keys again when %s ends the editor of a label',
      async (ends) => {
        press('mouse');
        key({ key: 'F2' });
        const field = await screen.findByRole('textbox', { name: 'Label' });
        expect(document.activeElement).toBe(field);
        fireEvent.change(field, { target: { value: 'Customer' } });
        key({ key: ends });
        await waitFor(() => {
          expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
        });
        withSpace(() => {
          expect(view().svg.style.cursor).toBe('grab');
        });
        await readsSettled();
        expect(sent).toHaveLength(ends === 'Enter' ? 1 : 0);
      },
    );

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

    it('says where a paste goes, but not with the space bar held, when it only moves the view', async () => {
      holdCopy({
        model: MODEL,
        viewClass: 'ArchimateDiagramModel',
        objects: [
          {
            eClass: 'DiagramModelArchimateObject',
            id: CLIENT,
            archimateElement: '1337',
            bounds: { eClass: 'Bounds', x: 390, y: 63, width: 90, height: 40 },
          },
        ],
        connections: [],
        concepts: [],
        profiles: [],
      });
      press('mouse');
      withSpace(() => {
        press('mouse', 0, onFigure(INSURANT));
      });
      key({ key: 'v', ctrlKey: true });
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      // At the press on Client, whose copy it is.
      expect(sent[0]).toMatchObject({ type: 'paste', offset: { x: 20, y: 8 } });
    });

    /** The menu of a right click on Client. */
    const menuOfClient = async () => {
      press('mouse', 2);
      fireEvent.contextMenu(view().svg, onFigure());
      const menu = await screen.findByRole('menu');
      // An entry of it has the focus, or in the touch shell what holds the menu.
      await waitFor(() => {
        expect([view().host, document.body]).not.toContain(document.activeElement);
      });
      return menu;
    };
    /** The focus is the view's again, once the menu is gone. */
    const backInView = () =>
      waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(view().host);
      });

    it('shows no ring when a menu closed by the mouse gives the focus back, and one when it was by a key', async () => {
      const item = within(await menuOfClient()).getByRole('menuitem', {
        name: /^Select Objects of Same Type/,
      });
      expect(view().host.dataset.focusFromPress).toBeUndefined();
      fireEvent.pointerDown(item, { button: 0, pointerType: 'mouse' });
      fireEvent.pointerUp(item, { button: 0, pointerType: 'mouse' });
      fireEvent.click(item);
      await backInView();
      expect(view().host.dataset.focusFromPress).toBe('');
      fireEvent.keyDown(await menuOfClient(), { key: 'Escape' });
      await backInView();
      expect(view().host.dataset.focusFromPress).toBeUndefined();
    });

    it('lets a scroll over the editor of a label move the view, which brings the editor along, and Ctrl zoom it', async () => {
      press('mouse');
      key({ key: 'F2' });
      const field = await screen.findByRole('textbox', { name: 'Label' });
      const before = onFigure();
      expect(fireEvent.wheel(field, { deltaY: 40 })).toBe(false);
      expect(onFigure()).toEqual({ clientX: before.clientX, clientY: before.clientY - 40 });
      const scaled = view().svg.querySelector(':scope > g')?.getAttribute('transform');
      expect(fireEvent.wheel(field, { deltaY: -100, ctrlKey: true })).toBe(false);
      expect(view().svg.querySelector(':scope > g')?.getAttribute('transform')).not.toBe(scaled);
      expect(field.isConnected).toBe(true);
    });
  },
);

describe('the focus that goes on from the editor of a label in the touch shell (#686)', () => {
  it('stays where it went, and is not taken to the view', async () => {
    await showIn('touch');
    press('mouse');
    key({ key: 'F2' });
    await screen.findByRole('textbox', { name: 'Label' });
    // The test's browser lets the element beside win at the end in any case, so the focus that the
    // view would get meanwhile tells.
    const took = vi.fn();
    view().host.addEventListener('focus', took);
    const beside = document.body.appendChild(document.createElement('input'));
    act(() => {
      beside.focus();
    });
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: 'Label' })).toBeNull();
    });
    expect(document.activeElement).toBe(beside);
    expect(took).not.toHaveBeenCalled();
    beside.remove();
  });
});

describe('the Format Painter of the classic shell and a press that moves the view (#686)', () => {
  /** The painter of the palette, by what it holds. */
  const painter = () =>
    screen.getByRole('button', { name: /^Format Painter/ }).getAttribute('aria-label');
  const EMPTY = 'Format Painter (empty)';
  const PRIMED = 'Format Painter (primed)';
  /** A double click beside every figure, which clears the painter. */
  const doubleClickBeside = () =>
    fireEvent.doubleClick(view().svg, { button: 0, clientX: -50, clientY: -50 });
  beforeEach(async () => {
    await showIn('classic');
    fireEvent.click(screen.getByRole('button', { name: EMPTY }));
  });
  /** The painter holds the format of a group, which differs from that of the figures. */
  const prime = () => {
    act(() => {
      setPainterSource(
        painterSourceOf(MODEL, { fillColor: '#123456' }, { eClass: 'DiagramModelGroup' }),
      );
    });
  };

  it('takes no format by it, and does by a press without the space bar', () => {
    withSpace(() => {
      press('mouse');
    });
    expect(painter()).toBe(EMPTY);
    press('mouse');
    expect(painter()).toBe(PRIMED);
  });

  it('paints nothing by it, nor by the middle button, and does by a press without either', async () => {
    prime();
    withSpace(() => {
      press('mouse');
    });
    press('mouse', 1);
    // The keys take the focus away and back, so that the view shows its ring.
    act(() => {
      view().host.blur();
    });
    key({ key: 'Tab' });
    act(() => {
      view().host.focus();
    });
    expect(view().host.dataset.focusFromPress).toBeUndefined();
    press('mouse', 0, onFigure(INSURANT));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent).toMatchObject([
      { type: 'setFormat', target: { kind: 'component', id: INSURANT } },
    ]);
    // The press leaves the view the keys, and takes the ring away.
    expect(document.activeElement).toBe(view().host);
    expect(view().host.dataset.focusFromPress).toBe('');
  });

  it('paints nothing by it after a press whose release it did not hear', async () => {
    prime();
    act(() => {
      view().svg.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0, ...onFigure() }),
      );
    });
    withSpace(() => {
      press('mouse');
    });
    press('mouse', 0, onFigure(INSURANT));
    await waitFor(() => {
      expect(sent.length).toBeGreaterThan(0);
    });
    expect(sent).toMatchObject([{ target: { id: INSURANT } }]);
  });

  it('keeps its format at a double click with the space bar held, and clears it without', () => {
    prime();
    withSpace(doubleClickBeside);
    expect(painter()).toBe(PRIMED);
    doubleClickBeside();
    expect(painter()).toBe(EMPTY);
  });
});

it('a scroll over the palette of the classic shell moves no view (#686)', async () => {
  await showIn('classic');
  const before = onFigure();
  const tool = screen.getByRole('button', { name: 'Marquee' });
  expect(fireEvent.wheel(tool, { deltaY: 40 })).toBe(true);
  expect(onFigure()).toEqual(before);
});

it('a scroll over the action bar of the touch shell moves the view, which brings the bar along (#686)', async () => {
  await showIn('touch');
  press('mouse');
  const bar = await screen.findByRole('toolbar', { name: 'Actions of Client' });
  const before = onFigure();
  expect(fireEvent.wheel(within(bar).getByRole('button', { name: 'Rename' }), { deltaY: 40 })).toBe(
    false,
  );
  expect(onFigure()).toEqual({ clientX: before.clientX, clientY: before.clientY - 40 });
});
