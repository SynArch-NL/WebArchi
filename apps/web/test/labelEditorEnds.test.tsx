// @vitest-environment happy-dom

// How the editor over a figure's label ends (#663), in both shells: a press anywhere outside it stores
// what was typed, once and for its own figure, before the press does anything else, and so does another
// label that is edited in its place. The presses here send no blur, and no mouse event that would move the
// focus, as browsers differ in what they give the focus to; the order of a real browser is held by the GUI
// flow of `touch-shell-edits.spec.ts`. A press on the view also leaves a field of the details beside it.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { navigate } from '../src/routing.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { dropped, notices } from './notices.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const OTHER_VIEW = '3641';
const layered = fixtures.views[LAYERED];
const client = fixtures.concepts['1337'];
if (layered === undefined || client === undefined) {
  throw new Error('The fixtures lack the Layered View or Client');
}
/** The figures of Client and Insurant, and one that refers to another view. */
const CLIENT = '4071';
const INSURANT = '4072';
const REFERENCE = 'a-reference';
/** The concepts of those two, with the names that the view shows. */
const CONCEPT = { [CLIENT]: '1337', [INSURANT]: '1368' };
const TYPED = 'Customer';
const RENAMED = { type: 'rename', target: { kind: 'concept', id: CONCEPT[CLIENT] }, name: TYPED };

useLayoutHeight(4000);
useFixtureServer();

let role: 'editor' | 'reader';
let sent: Operation[];

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  role = 'editor';
  sent = [];
  const children = [
    ...(layered.view.children as readonly unknown[]),
    {
      eClass: 'DiagramModelReference',
      id: REFERENCE,
      name: '',
      features: [],
      sourceConnections: [],
      targetConnections: [],
      children: [],
      referencedModel: OTHER_VIEW,
      bounds: { eClass: 'Bounds', x: 1000, y: 20, width: 120, height: 55 },
    },
  ];
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role, manage: false } }),
    ),
    http.get(`*/api/models/${MODEL}/views/:viewId`, ({ params }) =>
      HttpResponse.json(
        params.viewId === OTHER_VIEW
          ? { ...layered, view: { ...layered.view, id: OTHER_VIEW, name: 'Other', children: [] } }
          : { ...layered, view: { ...layered.view, children } },
      ),
    ),
    // Every concept of the view by the name that the view shows.
    http.get(`*/api/models/${MODEL}/concepts/:conceptId`, ({ params }) => {
      const id = String(params.conceptId);
      const name = layered.concepts.find((concept) => concept.id === id)?.name;
      return HttpResponse.json({ ...client, id, name, version: `v-${id}` });
    }),
    http.get(`*/api/models/${MODEL}/concepts/:conceptId/:list`, () =>
      HttpResponse.json({ items: [] }),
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

/** Nothing is under way any more that the test could still have asked for. */
async function expectSent(...expected: readonly object[]) {
  await waitFor(() => {
    expect(sent.length).toBeGreaterThanOrEqual(expected.length);
  });
  await readsSettled();
  await readsSettled();
  expect(sent).toHaveLength(expected.length);
  expect(sent).toMatchObject(expected);
}

const host = (view = LAYERED) => document.querySelector<HTMLElement>(`[data-view="${view}"]`);
function canvas(): SVGSVGElement {
  const svg = host()?.querySelector<SVGSVGElement>(':scope > div > svg, :scope > svg');
  if (svg == null) {
    throw new Error('The view does not show yet');
  }
  return svg;
}

/** The window's point in a figure, as far from its top left; its label is near the top. */
function pointIn(id: string, dx = 20, dy = 8) {
  const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
    canvas().querySelector(`[data-id="${id}"]`)?.getAttribute('transform') ?? '',
  );
  const [, left = '0', top = '0', k = '1'] =
    /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
      canvas().querySelector(':scope > g')?.getAttribute('transform') ?? '',
    ) ?? [];
  if (place === null) {
    throw new Error(`No figure ${id}`);
  }
  return {
    clientX: (Number(place[1]) + dx) * Number(k) + Number(left),
    clientY: (Number(place[2]) + dy) * Number(k) + Number(top),
  };
}
/** Above and left of every figure. */
const BACKGROUND = { clientX: 1, clientY: 1 };

interface Pointer {
  readonly pointerType: 'touch' | 'pen' | 'mouse';
  readonly pointerId?: number;
}
const FINGER: Pointer = { pointerType: 'touch' };

/** A pointer goes down on an element, or up again, and nothing else. */
function down(on: Element, at = BACKGROUND, pointer = FINGER) {
  act(() => {
    on.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, ...pointer, ...at }),
    );
  });
}
function up(on: Element, at = BACKGROUND, pointer = FINGER) {
  act(() => {
    on.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 1, ...pointer, ...at }),
    );
  });
}
function tap(at: typeof BACKGROUND, on: Element = canvas(), pointer = FINGER) {
  down(on, at, pointer);
  up(on, at, pointer);
}

type Shell = 'touch' | 'classic';
async function show(shell: Shell) {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell(shell);
  renderWithProviders(<App />);
  await waitFor(() => {
    expect(canvas().querySelector(`[data-id="${CLIENT}"]`)).not.toBeNull();
  });
  await readsSettled();
}

const editor = () => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: 'Label' });
/** Edits the label of Client, which a tap selects first, and types in its editor. */
async function edit(text = TYPED, pointer = FINGER) {
  tap(pointIn(CLIENT), canvas(), pointer);
  await readsSettled();
  fireEvent.keyDown(host() ?? document.body, { key: 'F2' });
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Label' });
  type(field, text);
  return field;
}
const type = (field: HTMLElement, value: string) => {
  fireEvent.input(field, { target: { value } });
};

describe.each(['touch', 'classic'] as const)('the label editor of the %s shell (#663)', (shell) => {
  /** A control of the shell around the view. */
  const control = () =>
    screen.getAllByRole('button', { name: shell === 'touch' ? /Choose a View/ : /^Undo/ })[0] ??
    document.body;
  /** That control, when nothing around it hears of its press, as of one that react-aria handles. */
  const keepingControl = () => {
    const button = control();
    button.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });
    return button;
  };

  it.each([
    { way: 'on the background', at: () => BACKGROUND },
    { way: 'on another figure', at: () => pointIn(INSURANT) },
    { way: 'on its own figure', at: () => pointIn(CLIENT, 100, 50) },
    { way: 'on a control outside the view', on: control },
    { way: 'on a control that keeps the press to itself', on: keepingControl },
    { way: 'of a pen', pointer: { pointerType: 'pen' } as const },
    { way: 'of the mouse', pointer: { pointerType: 'mouse' } as const },
  ])('ends as a press begins, and stores its text once: $way', async ({ at, on, pointer }) => {
    await show(shell);
    await edit();
    const target = on?.() ?? canvas();
    down(target, at?.(), pointer);
    // Whether the press then taps, moves the view, or becomes a pinch.
    expect(editor()).toBeNull();
    up(target, at?.(), pointer);
    await expectSent(RENAMED);
  });

  it('opens for another figure at a double tap, with its own text and none of the first', async () => {
    await show(shell);
    await edit();
    const at = pointIn(INSURANT);
    tap(at);
    tap(at);
    if (shell === 'classic') {
      // The browser's own double click opens it there.
      fireEvent.doubleClick(canvas(), at);
    }
    await waitFor(() => {
      expect(editor()?.value).toBe('Insurant');
    });
    expect(document.activeElement).toBe(editor());
    type(editor() ?? document.body, 'Insured');
    tap(BACKGROUND);
    await expectSent(RENAMED, { target: { id: CONCEPT[INSURANT] }, name: 'Insured' });
  });

  it('stores its text when another label is edited in its place without a press', async () => {
    await show(shell);
    await edit(TYPED, { pointerType: 'mouse' });
    fireEvent.doubleClick(canvas(), pointIn(INSURANT));
    expect(editor()?.value).toBe('Insurant');
    expect(document.activeElement).toBe(editor());
    await expectSent(RENAMED);
    expect(editor()?.value).toBe('Insurant');
  });

  it('stores its text at a press of a view reference, which opens its view', async () => {
    await show(shell);
    await edit();
    const at = pointIn(REFERENCE, 20, 40);
    tap(at);
    tap(at);
    if (shell === 'classic') {
      fireEvent.doubleClick(canvas(), at);
    }
    await waitFor(() => {
      expect(host(OTHER_VIEW)).not.toBeNull();
    });
    await expectSent(RENAMED);
    expect(notices()).toEqual([]);
  });

  it('stays at a press in it, and Enter then stores the text once', async () => {
    await show(shell);
    const field = await edit();
    tap({ clientX: 5, clientY: 5 }, field);
    expect(editor()).toBe(field);
    expect(field.value).toBe(TYPED);
    await expectSent();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(editor()).toBeNull();
    if (shell === 'classic') {
      // The keys of the view work on.
      expect(document.activeElement).toBe(host());
    }
    tap(BACKGROUND);
    await expectSent(RENAMED);
  });

  it('sends nothing at a press when the text is as it was', async () => {
    await show(shell);
    await edit('Client');
    tap(BACKGROUND);
    expect(editor()).toBeNull();
    await expectSent();
    expect(notices()).toEqual([]);
  });

  it('keeps a pasted name on one line', async () => {
    await show(shell);
    await edit('Cus\ntomer');
    tap(BACKGROUND);
    await expectSent(RENAMED);
  });

  it('gives the text up at Escape, also when a press follows', async () => {
    await show(shell);
    fireEvent.keyDown(await edit(), { key: 'Escape' });
    expect(editor()).toBeNull();
    tap(BACKGROUND);
    await expectSent();
    expect(notices()).toEqual([]);
  });

  it('stores a text that is still being composed as far as it is', async () => {
    await show(shell);
    const field = await edit('Caf');
    fireEvent.compositionStart(field);
    type(field, 'Café');
    tap(BACKGROUND);
    expect(editor()).toBeNull();
    await expectSent({ ...RENAMED, name: 'Café' });
  });
});

describe('the label editor of the touch shell whose view goes (#663)', () => {
  /** The address changes as a browser tells of it: by `popstate`, and then by `hashchange`. */
  const goTo = (move: () => void) => {
    act(move);
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    act(() => {
      window.dispatchEvent(new Event('hashchange'));
    });
  };

  it('stores its text when the user goes to another view without a press', async () => {
    await show('touch');
    await edit();
    goTo(() => {
      window.history.replaceState(null, '', `#/models/${MODEL}/views/${OTHER_VIEW}`);
    });
    await waitFor(() => {
      expect(host(OTHER_VIEW)).not.toBeNull();
    });
    await expectSent(RENAMED);
    expect(notices()).toEqual([]);
  });

  it('drops its text with a notice when the app leaves the view by itself', async () => {
    await show('touch');
    await edit();
    goTo(() => {
      navigate({ screen: 'workbench', modelId: MODEL }, true);
    });
    await waitFor(() => {
      expect(host()).toBeNull();
    });
    await expectSent();
    expect(notices()).toEqual([dropped(`Label "${TYPED}"`)]);
  });

  it('drops its text with a notice when the user may only read by now', async () => {
    await show('touch');
    await edit();
    role = 'reader';
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('access', {});
    });
    await waitFor(() => {
      expect(editor()).toBeNull();
    });
    await expectSent();
    expect(notices()).toEqual([dropped(`Label "${TYPED}"`)]);
  });
});

describe('a press on the view leaves a field of the details beside it (#663)', () => {
  const NAME = 'Name';
  /** Types in a field of the details sheet, which holds the focus. */
  async function typeInSheet(field: string, text: string) {
    const sheet = screen.getByRole('complementary', { name: 'Details' });
    if (within(sheet).queryByLabelText(field) === null) {
      fireEvent.click(within(sheet).getAllByRole('button')[0] ?? sheet);
    }
    const input = await within(sheet).findByLabelText<HTMLInputElement>(field);
    input.focus();
    type(input, text);
    return input;
  }

  it.each([
    { on: 'the selected figure', field: NAME, select: CLIENT, expected: RENAMED },
    { on: 'another figure', field: NAME, select: CLIENT, at: INSURANT, expected: RENAMED },
    {
      on: 'an empty spot, with the view in the sheet',
      field: 'Documentation',
      expected: { type: 'setDocumentation', target: { id: LAYERED }, documentation: TYPED },
    },
  ])('at $on, and its text applies once', async ({ field, select, at = select, expected }) => {
    await show('touch');
    if (select !== undefined) {
      tap(pointIn(select));
      await readsSettled();
    }
    const input = await typeInSheet(field, TYPED);
    down(canvas(), at === undefined ? BACKGROUND : pointIn(at));
    expect(document.activeElement).not.toBe(input);
    up(canvas(), at === undefined ? BACKGROUND : pointIn(at));
    await expectSent(expected);
    expect(notices()).toEqual([]);
  });
});
