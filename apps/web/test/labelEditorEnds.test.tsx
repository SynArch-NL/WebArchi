// @vitest-environment happy-dom

// How the editor over a figure's label ends (#663), in both shells: a press anywhere outside it stores
// what was typed, once and for its own figure, before the press does anything else, and so does another
// label that is edited in its place. The presses here send no blur, and no mouse event that would move the
// focus, as browsers differ in what they give the focus to; the order of a real browser is held by the GUI
// flow of `touch-shell-edits.spec.ts`. A press on the view also leaves a field of the details beside it.
// The click of a finger that ends the edit presses nothing that came under it meanwhile
// (`pressedClicks.test.tsx` has the rule itself), an editor that opens again goes on with the text that
// was just stored, and a text that cannot be stored any more is named in the notice of #571.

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
import { gate } from './gate.ts';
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
/** A note of two lines, in a place without figures. */
const NOTE = 'a-note';
const NOTED = 'First line\nSecond line';
/** The concepts of those two, with the names that the view shows. */
const CONCEPT = { [CLIENT]: '1337', [INSURANT]: '1368' };
const TYPED = 'Customer';
/** What someone else makes of a text, which has its first word on one line in every figure. */
const BY_OTHERS = 'Someone who buys it';
const RENAMED = { type: 'rename', target: { kind: 'concept', id: CONCEPT[CLIENT] }, name: TYPED };

useLayoutHeight(4000);
useFixtureServer();

let role: 'editor' | 'reader';
let sent: Operation[];
/** What the app-api stores: the names of the concepts, the note, and how often each changed. */
let names: Map<string, string>;
let noted: string;
let changes: Map<string, number>;
const versionOf = (id: string) => `v-${id}-${changes.get(id) ?? 0}`;
/** The reads of the view answer once it is there, and those of the tree once this one is. */
let viewReads: Promise<void>;
let treeReads: Promise<void>;
/** How many reads of a view were answered. */
let viewsRead: number;
/** How many reads of the tree wait for that. */
let treeWaits: number;
/** Answers an edit in place of the app-api, or makes it wait; the edit is stored when it gives nothing. */
let answer: (operation: Operation) => Promise<Response | undefined> | Response | undefined;
/** The answer of the app-api that refuses an edit. */
const refusal = (status: number, code: string) =>
  HttpResponse.json({ statusCode: status, code, message: 'refused' }, { status });

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  role = 'editor';
  sent = [];
  names = new Map(layered.concepts.map(({ id, name }) => [id, name]));
  noted = NOTED;
  changes = new Map();
  viewReads = Promise.resolve();
  treeReads = Promise.resolve();
  treeWaits = 0;
  viewsRead = 0;
  answer = () => undefined;
  const children = () => [
    ...(layered.view.children as readonly unknown[]),
    {
      eClass: 'DiagramModelNote',
      id: NOTE,
      content: noted,
      features: [],
      sourceConnections: [],
      targetConnections: [],
      bounds: { eClass: 'Bounds', x: 1200, y: 20, width: 185, height: 80 },
    },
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
    http.get(`*/api/models/${MODEL}/views/:viewId`, async ({ params }) => {
      await viewReads;
      viewsRead += 1;
      return HttpResponse.json(
        params.viewId === OTHER_VIEW
          ? { ...layered, view: { ...layered.view, id: OTHER_VIEW, name: 'Other', children: [] } }
          : {
              ...layered,
              view: { ...layered.view, children: children() },
              concepts: layered.concepts.map((each) => ({ ...each, name: names.get(each.id) })),
              versions: { ...layered.versions, [NOTE]: versionOf(NOTE) },
            },
      );
    }),
    // It gives no answer itself, so the fixture's does.
    http.get(new RegExp(`/api/models/${MODEL}/tree`), async () => {
      treeWaits += 1;
      await treeReads;
      treeWaits -= 1;
    }),
    http.get(`*/api/models/${MODEL}/concepts/:conceptId`, ({ params }) => {
      const id = String(params.conceptId);
      return HttpResponse.json({ ...client, id, name: names.get(id), version: versionOf(id) });
    }),
    http.get(`*/api/models/${MODEL}/concepts/:conceptId/:list`, () =>
      HttpResponse.json({ items: [] }),
    ),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      const other = await answer(operation);
      if (other !== undefined) {
        return other;
      }
      const documents =
        operation.type === 'setDocumentation' && operation.target.kind === 'concept';
      if (operation.type !== 'rename' && operation.type !== 'setContent' && !documents) {
        return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
      }
      const { target } = operation;
      if (target.kind === 'model' || operation.expected !== versionOf(target.id)) {
        return refusal(409, 'ConflictingChange');
      }
      changes.set(target.id, (changes.get(target.id) ?? 0) + 1);
      const expected = versionOf(target.id);
      const inverse: Operation =
        operation.type === 'rename'
          ? { ...operation, name: names.get(target.id) ?? '', expected }
          : operation.type === 'setContent'
            ? { ...operation, content: noted, expected }
            : { ...operation, documentation: '', expected };
      if (operation.type === 'rename') {
        names.set(target.id, operation.name);
      } else if (operation.type === 'setContent') {
        noted = operation.content;
      }
      const versions = [{ target, version: expected }];
      return HttpResponse.json({ ...recorded.renameResult, versions, inverse });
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

/** The finger lifts where something else lies by then, which gets the click of the browser. */
function liftOver(pressed: Element, under: Element) {
  const onTop = vi.spyOn(document, 'elementFromPoint').mockReturnValue(under);
  up(pressed);
  fireEvent.click(under, { detail: 1 });
  onTop.mockRestore();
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
/** Edits a label by a double tap, for which the classic shell waits for the browser's double click. */
function doubleTap(shell: Shell, at: typeof BACKGROUND) {
  tap(at);
  tap(at);
  if (shell === 'classic') {
    fireEvent.doubleClick(canvas(), at);
  }
}
/** Edits the label of a figure, which a tap selects first, and types in its editor. */
async function edit(text = TYPED, pointer = FINGER, id = CLIENT) {
  tap(pointIn(id), canvas(), pointer);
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
    { way: 'on its own figure', at: () => pointIn(CLIENT, 80, 20) },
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
    doubleTap(shell, pointIn(INSURANT));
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
    doubleTap(shell, pointIn(REFERENCE, 20, 40));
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

  it('drops its text with a notice when the user may only read by now', async () => {
    await show(shell);
    await edit();
    role = 'reader';
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('access', {});
    });
    await waitFor(() => {
      expect(editor()).toBeNull();
    });
    tap(BACKGROUND);
    await expectSent();
    expect(notices()).toEqual([dropped(`Label "${TYPED}"`)]);
  });

  it.each([
    {
      how: 'at a press',
      end: () => {
        tap(BACKGROUND);
      },
    },
    {
      how: 'at Ctrl+Enter',
      end: (on: Element) => fireEvent.keyDown(on, { key: 'Enter', ctrlKey: true }),
    },
    {
      how: 'at Cmd+Enter',
      end: (on: Element) => fireEvent.keyDown(on, { key: 'Enter', metaKey: true }),
    },
  ])(
    'keeps the lines of a note, in which Enter adds one, and stores them $how',
    async ({ end }) => {
      await show(shell);
      const field = await edit('One\nTwo', FINGER, NOTE);
      expect(field.value).toBe('One\nTwo');
      // Not prevented, so the browser adds the line; the editor stays.
      expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true);
      expect(editor()).toBe(field);
      type(field, 'One\nTwo\n\nThree');
      end(field);
      expect(editor()).toBeNull();
      await expectSent({ type: 'setContent', target: { id: NOTE }, content: 'One\nTwo\n\nThree' });
      expect(notices()).toEqual([]);
    },
  );

  const RENAMED_AGAIN = { ...RENAMED, name: 'Customers' };
  it.each([
    { gave: 'the name that the view shows', name: 'Client' },
    { gave: 'an own one from between', name: TYPED },
    { gave: 'another name', name: BY_OTHERS },
    { gave: 'the last own one, and changed more', name: 'Customers', goes: true },
  ])(
    'over two own names that no read shows, when someone else gave $gave (#567)',
    async ({ name, goes }) => {
      await show(shell);
      await edit(TYPED);
      const read = gate();
      viewReads = read.passed;
      tap(BACKGROUND);
      const editAgain = async (begins: string, text: string, stored: number) => {
        await waitFor(() => {
          expect(changes.get(CONCEPT[CLIENT])).toBe(stored);
        });
        doubleTap(shell, pointIn(CLIENT, 45));
        await waitFor(() => {
          expect(editor()?.value).toBe(begins);
        });
        type(editor() ?? document.body, text);
        tap(BACKGROUND);
      };
      await editAgain(TYPED, 'Customers', 1);
      await waitFor(() => {
        expect(changes.get(CONCEPT[CLIENT])).toBe(2);
      });
      names.set(CONCEPT[CLIENT], name);
      changes.set(CONCEPT[CLIENT], 3);
      await editAgain('Customers', 'Our customers', 3);
      if (goes !== true) {
        await waitFor(() => {
          expect(notices()).toEqual([expect.stringContaining('was changed since it was read')]);
        });
      }
      read.open();
      const over = { ...RENAMED, name: 'Our customers', expected: 'v-1337-3' };
      await expectSent(RENAMED, RENAMED_AGAIN, ...(goes === true ? [over] : []));
      expect(names.get(CONCEPT[CLIENT])).toBe(goes === true ? 'Our customers' : name);
    },
  );

  it("is a conflict over someone else's name that neither the view nor the editor showed (#567)", async () => {
    await show(shell);
    const [concept, view] = [gate(), gate()];
    // What the details show of the object is read by then.
    tap(pointIn(CLIENT));
    await readsSettled();
    server.use(
      // It gives no answer itself, so the one of the other tests does.
      http.get(`*/api/models/${MODEL}/concepts/${CONCEPT[CLIENT]}`, () => concept.passed),
    );
    fireEvent.keyDown(host() ?? document.body, { key: 'F2' });
    type(editor() ?? document.body, TYPED);
    names.set(CONCEPT[CLIENT], 'Patron');
    changes.set(CONCEPT[CLIENT], 1);
    viewReads = view.passed;
    const lastChange = { ...recorded.renameResult.lastChange, by: 'someone-else' };
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('change', { lastChange, operations: ['rename'] });
    });
    // The view is read while the rename waits for its read, and so does not show what it finds.
    tap(BACKGROUND);
    const before = viewsRead;
    view.open();
    await waitFor(() => {
      expect(viewsRead).toBeGreaterThan(before);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(canvas().querySelector(`[data-id="${CLIENT}"]`)?.textContent).toBe('Client');
    doubleTap(shell, pointIn(CLIENT, 45));
    await waitFor(() => {
      expect(editor()?.value).toBe(TYPED);
    });
    type(editor() ?? document.body, 'Customers');
    tap(BACKGROUND);
    concept.open();
    await expectSent();
    expect(names.get(CONCEPT[CLIENT])).toBe('Patron');
    const conflict: unknown = expect.stringContaining('was changed since it was read');
    expect(notices()).toEqual([conflict, conflict]);
  });

  it('begins with an own name that was read since, while the canvas keeps the read before it (#567)', async () => {
    await show(shell);
    await edit();
    const view = gate();
    viewReads = view.passed;
    tap(BACKGROUND);
    await waitFor(() => {
      expect(names.get(CONCEPT[CLIENT])).toBe(TYPED);
    });
    // Another edit of the view is under way as the read is answered, so the canvas does not show it.
    const held = gate();
    answer = async () => {
      await held.passed;
      return undefined;
    };
    tap(pointIn(INSURANT));
    fireEvent.keyDown(host() ?? document.body, { key: 'F2' });
    type(await screen.findByRole('textbox', { name: 'Label' }), 'Insured');
    const before = viewsRead;
    tap(BACKGROUND);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    view.open();
    await waitFor(() => {
      expect(viewsRead).toBeGreaterThan(before);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(canvas().querySelector(`[data-id="${CLIENT}"]`)?.textContent).toBe('Client');
    doubleTap(shell, pointIn(CLIENT, 45));
    await waitFor(() => {
      expect(editor()?.value).toBe(TYPED);
    });
    fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
    held.open();
    await expectSent(RENAMED, { name: 'Insured' });
  });

  describe.each([
    { what: 'a name', id: CLIENT, was: 'Client', first: RENAMED, again: RENAMED_AGAIN },
    {
      what: 'a note',
      id: NOTE,
      was: NOTED,
      first: { type: 'setContent', target: { id: NOTE }, content: TYPED },
      again: { type: 'setContent', target: { id: NOTE }, content: 'Customers' },
    },
  ])('for $what that was just stored', ({ id, was, first, again }) => {
    /** Edits the text twice at a double tap on its own figure, the first time stored by `passes`. */
    async function editTwice(passes: typeof answer) {
      const answered = gate();
      answer = async (operation) => {
        await answered.passed;
        answer = () => undefined;
        return passes(operation);
      };
      await show(shell);
      await edit(TYPED, FINGER, id);
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()).not.toBeNull();
      });
      return answered.open;
    }

    it('begins with the text that was just stored, and stores the next one over it', async () => {
      const open = await editTwice(() => undefined);
      expect(editor()?.value).toBe(TYPED);
      type(editor() ?? document.body, 'Customers');
      tap(BACKGROUND);
      open();
      await expectSent(first, again);
      expect(notices()).toEqual([]);
      expect(id === NOTE ? noted : names.get(CONCEPT[CLIENT])).toBe('Customers');
    });

    it('sends nothing more when that text stays as it is', async () => {
      const open = await editTwice(() => undefined);
      open();
      await readsSettled();
      expect(editor()?.value).toBe(TYPED);
      tap(BACKGROUND);
      await expectSent(first);
      expect(notices()).toEqual([]);
    });

    it('stores the next one over the text before it when the first is refused', async () => {
      const open = await editTwice(() => refusal(400, 'InvalidOperation'));
      open();
      await waitFor(() => {
        expect(notices()).toHaveLength(1);
      });
      expect(editor()?.value).toBe(TYPED);
      type(editor() ?? document.body, 'Customers');
      tap(BACKGROUND);
      await expectSent(first, again);
      expect(notices()).toHaveLength(1);
      expect(id === NOTE ? noted : names.get(CONCEPT[CLIENT])).toBe('Customers');
    });

    it('begins with the last of two texts that wait for another edit, also once the first is sent', async () => {
      const answers = [gate(), gate()];
      answer = async () => {
        await answers[sent.length - 1]?.passed;
        return undefined;
      };
      await show(shell);
      await edit('Insured', FINGER, INSURANT);
      await edit(TYPED, FINGER, id);
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(TYPED);
      });
      type(editor() ?? document.body, 'Customers');
      tap(BACKGROUND);
      expect(sent).toHaveLength(1);
      answers[0]?.open();
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe('Customers');
      });
      fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
      answers[1]?.open();
      await expectSent({ name: 'Insured' }, first, again);
      expect(notices()).toEqual([]);
    });

    it('stores a third text over the two before it, while no read shows either', async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      const [read, answered] = [gate(), gate()];
      viewReads = read.passed;
      tap(BACKGROUND);
      await waitFor(() => {
        expect(changes.size).toBe(1);
      });
      answer = async () => {
        await answered.passed;
        return undefined;
      };
      for (const [text, next] of [
        [TYPED, 'Customers'],
        ['Customers', 'Our customers'],
      ] as const) {
        doubleTap(shell, pointIn(id, 60));
        await waitFor(() => {
          expect(editor()?.value).toBe(text);
        });
        type(editor() ?? document.body, next);
      }
      tap(BACKGROUND);
      answered.open();
      await waitFor(() => {
        expect(sent).toHaveLength(3);
      });
      read.open();
      await expectSent(first, again, { target: again.target });
      expect(notices()).toEqual([]);
      expect(id === NOTE ? noted : names.get(CONCEPT[CLIENT])).toBe('Our customers');
    });

    it('begins with it while no read shows it, and not once an Undo took it back', async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      // The view shows neither the edit nor the Undo meanwhile.
      const read = gate();
      viewReads = read.passed;
      tap(BACKGROUND);
      // The app-api answered, as there is something to undo.
      const undo = shell === 'touch' ? 'Undo' : /^Undo (Rename|Content)/;
      const button = await screen.findByRole('button', { name: undo });
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(TYPED);
      });
      fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
      fireEvent.click(button);
      await waitFor(() => {
        expect(sent).toHaveLength(2);
      });
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(was);
      });
      read.open();
      await readsSettled();
    });

    it('begins with the one before it once an Undo that waited for its edit took it back', async () => {
      const answered = gate();
      answer = async () => {
        await answered.passed;
        return undefined;
      };
      await show(shell);
      await edit('Insured', FINGER, INSURANT);
      await edit(TYPED, FINGER, id);
      tap(BACKGROUND);
      const read = gate();
      viewReads = read.passed;
      fireEvent.keyDown(host() ?? document.body, { key: 'z', ctrlKey: true });
      expect(sent).toHaveLength(1);
      answered.open();
      await waitFor(() => {
        expect(sent).toHaveLength(3);
        expect(id === NOTE ? noted : names.get(CONCEPT[CLIENT])).toBe(was);
      });
      // Once the answer of the Undo is there too.
      await vi.waitFor(() => {
        fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
        doubleTap(shell, pointIn(id, 60));
        expect(editor()?.value).toBe(was);
      });
      read.open();
      await expectSent({ name: 'Insured' }, first, { target: first.target });
      expect(notices()).toEqual([]);
    });

    const steps = (keys: string) => {
      for (const key of keys) {
        fireEvent.keyDown(host() ?? document.body, { key, ctrlKey: true });
      }
    };
    /** Edits the text once more at a double tap on its figure, whose editor begins with `begins`. */
    async function editAgain(begins: string) {
      await vi.waitFor(() => {
        fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
        // On the label, in the middle of the figure, however short the text is.
        doubleTap(shell, pointIn(id, id === NOTE ? 90 : 45));
        expect(editor()?.value).toBe(begins);
      });
      type(editor() ?? document.body, 'Our customers');
      tap(BACKGROUND);
    }
    const third = { ...again, [id === NOTE ? 'content' : 'name']: 'Our customers' };
    const stored = () => (id === NOTE ? noted : names.get(CONCEPT[CLIENT]));
    /** The Undo of the other figure's name. */
    const taken = { type: 'rename', target: { id: CONCEPT[INSURANT] } };
    const undone = (of: object) => ({ ...of, [id === NOTE ? 'content' : 'name']: was });

    it('begins with the one before it while an Undo of it waits for its answer, and stores the next one over that', async () => {
      const answered = gate();
      answer = async () => {
        await answered.passed;
        return undefined;
      };
      await show(shell);
      await edit(TYPED, FINGER, id);
      tap(BACKGROUND);
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      steps('z');
      await editAgain(was);
      expect(sent).toHaveLength(1);
      answered.open();
      await expectSent(first, undone(first), third);
      expect(notices()).toEqual([]);
      expect(stored()).toBe('Our customers');
    });

    it.each([
      { when: 'both are answered', waits: false },
      { when: 'both wait for a third', waits: true },
    ])('begins with it after an Undo of another edit, when $when', async ({ waits }) => {
      const [answered, read] = [gate(), gate()];
      answer = async () => {
        await (waits ? answered.passed : undefined);
        return undefined;
      };
      await show(shell);
      if (waits) {
        await edit('Insurer', FINGER, INSURANT);
      }
      await edit(TYPED, FINGER, id);
      if (!waits) {
        viewReads = read.passed;
      }
      doubleTap(shell, pointIn(INSURANT, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(waits ? 'Insurer' : 'Insurant');
      });
      type(editor() ?? document.body, 'Insured');
      tap(BACKGROUND);
      const before = waits ? [{ name: 'Insurer' }] : [];
      if (waits) {
        viewReads = read.passed;
      } else {
        await waitFor(() => {
          expect(changes.size).toBe(2);
        });
      }
      steps('z');
      answered.open();
      await waitFor(() => {
        expect(sent).toHaveLength(before.length + 3);
        expect(names.get(CONCEPT[INSURANT])).toBe(waits ? 'Insurer' : 'Insurant');
      });
      await editAgain(TYPED);
      read.open();
      await expectSent(...before, first, { name: 'Insured' }, taken, third);
      expect(notices()).toEqual([]);
      expect(stored()).toBe('Our customers');
    });

    it('begins with it once a Redo made it again', async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      const read = gate();
      viewReads = read.passed;
      tap(BACKGROUND);
      await waitFor(() => {
        expect(changes.size).toBe(1);
      });
      steps('zy');
      await waitFor(() => {
        expect(sent).toHaveLength(3);
        expect(stored()).toBe(TYPED);
      });
      await editAgain(TYPED);
      read.open();
      await expectSent(first, undone(first), first, third);
      expect(notices()).toEqual([]);
      expect(stored()).toBe('Our customers');
    });

    it('begins with what an Undo leaves that waits for another Undo, and stores the next one over that', async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      await edit('Insured', FINGER, INSURANT);
      tap(BACKGROUND);
      // The view shows both.
      await readsSettled();
      const [answered, read] = [gate(), gate()];
      answer = async () => {
        await answered.passed;
        return undefined;
      };
      viewReads = read.passed;
      steps('zz');
      await waitFor(() => {
        expect(sent).toHaveLength(3);
      });
      await editAgain(was);
      answered.open();
      await waitFor(() => {
        expect(sent).toHaveLength(5);
      });
      read.open();
      await expectSent(first, { name: 'Insured' }, taken, undone(first), third);
      expect(notices()).toEqual([]);
      expect(stored()).toBe('Our customers');
    });

    it('begins with the one before it after a refusal, also while the model is read again', async () => {
      await show(shell);
      answer = () => refusal(400, 'InvalidOperation');
      await edit(TYPED, FINGER, id);
      // The view, which takes no edit until it is read again, is there before the tree.
      const tree = gate();
      treeReads = tree.passed;
      tap(BACKGROUND);
      await waitFor(() => {
        expect(notices()).toHaveLength(1);
        expect(treeWaits).toBeGreaterThan(0);
      });
      // At an interval, and not at each change of the page, as a tap that comes too early gives a notice.
      await vi.waitFor(() => {
        if (editor() === null) {
          doubleTap(shell, pointIn(id, 60));
        }
        expect(editor()?.value).toBe(was);
      });
      expect(treeWaits).toBeGreaterThan(0);
      tree.open();
      await expectSent(first);
    });

    it('begins with the one before it when a refusal of an edit before it dropped it', async () => {
      await show(shell);
      const held = gate();
      answer = async () => {
        await held.passed;
        return refusal(400, 'InvalidOperation');
      };
      await edit('Insured', FINGER, INSURANT);
      await edit(TYPED, FINGER, id);
      tap(BACKGROUND);
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      await readsSettled();
      held.open();
      // That the first is not made, and that the second went with it.
      await waitFor(() => {
        expect(notices()).toHaveLength(2);
      });
      await readsSettled();
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(was);
      });
      await expectSent({ name: 'Insured' });
    });

    it('begins with it after an Undo that was refused, also while the model is read again', async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      tap(BACKGROUND);
      await expectSent(first);
      answer = () => refusal(400, 'InvalidOperation');
      const tree = gate();
      treeReads = tree.passed;
      steps('z');
      await waitFor(() => {
        expect(notices()).toHaveLength(1);
        expect(treeWaits).toBeGreaterThan(0);
      });
      await editAgain(TYPED);
      expect(treeWaits).toBeGreaterThan(0);
      answer = () => undefined;
      tree.open();
      await expectSent(first, undone(first), third);
      expect(stored()).toBe('Our customers');
    });

    it('begins with the one before it after an Undo that was stored, but whose answer is lost', async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      const read = gate();
      viewReads = read.passed;
      tap(BACKGROUND);
      await waitFor(() => {
        expect(changes.size).toBe(1);
      });
      answer = () => {
        answer = () => undefined;
        // It has its version from before the edit again, which follows from what it holds.
        changes.clear();
        names.set(CONCEPT[CLIENT], 'Client');
        noted = NOTED;
        return refusal(503, 'StorageUnavailable');
      };
      steps('z');
      await waitFor(() => {
        expect(notices()).toHaveLength(1);
      });
      await editAgain(was);
      await waitFor(() => {
        expect(sent).toHaveLength(3);
      });
      read.open();
      await expectSent(first, undone(first), third);
      expect(notices()).toHaveLength(1);
      expect(stored()).toBe('Our customers');
    });

    it("does not go over someone else's text that the view does not show yet", async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      const read = gate();
      viewReads = read.passed;
      tap(BACKGROUND);
      await waitFor(() => {
        expect(changes.size).toBe(1);
      });
      names.set(CONCEPT[CLIENT], BY_OTHERS);
      noted = BY_OTHERS;
      changes.set(id === NOTE ? NOTE : CONCEPT[CLIENT], 2);
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(TYPED);
      });
      type(editor() ?? document.body, 'Customers');
      tap(BACKGROUND);
      await waitFor(() => {
        expect(notices()).toHaveLength(1);
      });
      expect(id === NOTE ? noted : names.get(CONCEPT[CLIENT])).toBe(BY_OTHERS);
      read.open();
      // The web finds it for a name, as it reads the concept, and the app-api for a note.
      await expectSent(...(id === NOTE ? [first, again] : [first]));
    });

    it("begins with someone else's text once the view shows it, whatever is read still", async () => {
      await show(shell);
      await edit(TYPED, FINGER, id);
      // The tree and its folders are read again after the edit and the change, and answer later.
      const tree = gate();
      treeReads = tree.passed;
      tap(BACKGROUND);
      await waitFor(() => {
        expect(changes.size).toBe(1);
      });
      names.set(CONCEPT[CLIENT], BY_OTHERS);
      noted = BY_OTHERS;
      changes.set(id === NOTE ? NOTE : CONCEPT[CLIENT], 2);
      const lastChange = { ...recorded.renameResult.lastChange, by: 'someone-else' };
      act(() => {
        FakeEventSource.opened.at(-1)?.emit('change', { lastChange, operations: ['rename'] });
      });
      await waitFor(() => {
        expect(host()?.textContent).toContain('Someone');
      });
      expect(treeWaits).toBeGreaterThan(0);
      doubleTap(shell, pointIn(id, 60));
      await waitFor(() => {
        expect(editor()?.value).toBe(BY_OTHERS);
      });
      tree.open();
      await expectSent(first);
    });
  });
});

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
/** The user goes to another view by the address, without a press on the page. */
async function goToOtherView() {
  goTo(() => {
    window.history.replaceState(null, '', `#/models/${MODEL}/views/${OTHER_VIEW}`);
  });
  await waitFor(() => {
    expect(host(OTHER_VIEW)).not.toBeNull();
  });
}

it('the label editor begins with a name set in the Properties after one in place, while both wait behind a gesture (#663)', async () => {
  const copied = gate();
  server.use(
    http.post(`*/api/models/${MODEL}/views/${LAYERED}/snapshot`, async () => {
      await copied.passed;
      return new HttpResponse(null, { status: 503 });
    }),
  );
  await show('classic');
  // The paste waits for its copy, which fails in the end.
  tap(pointIn(INSURANT));
  for (const key of 'cv') {
    fireEvent.keyDown(host() ?? document.body, { key, ctrlKey: true });
  }
  await edit(TYPED);
  tap(BACKGROUND);
  tap(pointIn(CLIENT));
  const field = await screen.findByRole('textbox', { name: 'Name:' });
  fireEvent.change(field, { target: { value: 'Customers' } });
  fireEvent.blur(field);
  expect(sent).toEqual([]);
  doubleTap('classic', pointIn(CLIENT, 60));
  await waitFor(() => {
    expect(editor()?.value).toBe('Customers');
  });
  fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
  copied.open();
  await expectSent(RENAMED, { ...RENAMED, name: 'Customers' });
  expect(names.get(CONCEPT[CLIENT])).toBe('Customers');
});

describe('the label editor begins with a name that waits behind another edit (#567)', () => {
  it.each([
    {
      from: 'the Properties, for several objects',
      give: async () => {
        tap(pointIn(CLIENT));
        const other = { ...pointIn(INSURANT), shiftKey: true };
        tap(other);
        const field = await screen.findByRole('textbox', { name: 'Name:' });
        fireEvent.change(field, { target: { value: 'Buyer' } });
        fireEvent.blur(field);
      },
      sends: { type: 'compound', operations: [{ name: 'Buyer' }, { name: 'Buyer' }] },
    },
    {
      from: 'the model tree',
      give: async () => {
        for (const folder of ['Business', 'Actors']) {
          fireEvent.doubleClick(await screen.findByRole('treeitem', { name: folder }));
        }
        const row = await screen.findByRole('treeitem', { name: 'Client' });
        fireEvent.click(row);
        fireEvent.keyDown(row, { key: 'F2' });
        const field = screen.getByRole('textbox', { name: 'New name' });
        fireEvent.change(field, { target: { value: 'Buyer' } });
        fireEvent.keyDown(field, { key: 'Enter' });
      },
      sends: { ...RENAMED, name: 'Buyer' },
    },
  ])('given in $from', async ({ give, sends }) => {
    server.use(
      http.get(`*/api/models/${MODEL}/versions`, ({ request }) => {
        const items = new URL(request.url).searchParams.getAll('ids').map((id) => ({
          target: { kind: 'concept', id },
          version: versionOf(id),
          name: names.get(id),
        }));
        return HttpResponse.json({ items, missing: [] });
      }),
    );
    await show('classic');
    const held = gate();
    answer = async () => {
      await held.passed;
      return undefined;
    };
    await edit('Noted', FINGER, NOTE);
    tap(BACKGROUND);
    await give();
    doubleTap('classic', pointIn(CLIENT, 45));
    await waitFor(() => {
      expect(editor()?.value).toBe('Buyer');
    });
    fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
    expect(sent).toHaveLength(1);
    held.open();
    await expectSent({ content: 'Noted' }, sends);
  });
});

describe('the rename in place of a concept that is changed while its editor is open (#567)', () => {
  /** Sets the documentation of Client, which it selects, in the Properties. */
  const setDocumentation = async () => {
    tap(pointIn(CLIENT));
    const field = await screen.findByRole('textbox', { name: 'Documentation:' });
    fireEvent.change(field, { target: { value: 'Buys insurance' } });
    fireEvent.blur(field);
  };
  const documented = { type: 'setDocumentation', target: RENAMED.target };
  const pressWithCtrl = (key: string) => {
    fireEvent.keyDown(host() ?? document.body, { key, ctrlKey: true });
  };
  /** Replaces the name of Client, for which the view is read again. */
  const replaceName = async () => {
    server.use(
      http.get(`*/api/models/${MODEL}/versions`, () => {
        const id = CONCEPT[CLIENT];
        const target = { kind: 'concept', id };
        const items = [{ target, version: versionOf(id), name: names.get(id) }];
        return HttpResponse.json({ items, missing: [] });
      }),
    );
    pressWithCtrl('f');
    const dialog = within(await screen.findByRole('dialog', { name: 'Find/Replace' }));
    fireEvent.change(dialog.getByLabelText('Find:'), { target: { value: 'Client' } });
    fireEvent.change(dialog.getByLabelText('Replace With:'), { target: { value: 'Insurer' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Replace All' }));
    await nextTask();
  };
  const replaced = { ...RENAMED, name: 'Insurer' };
  const nextTask = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  /** Opens the editor of Client's name, and waits until it has read the concept. */
  const openEditor = async (begins = 'Client') => {
    doubleTap('classic', pointIn(CLIENT, 45));
    await waitFor(() => {
      expect(editor()?.value).toBe(begins);
    });
    await nextTask();
  };
  const store = () => {
    type(editor() ?? document.body, TYPED);
    tap(BACKGROUND);
  };

  it.each([
    {
      by: 'the Properties',
      start: setDocumentation,
      sends: [documented],
    },
    {
      by: 'an Undo',
      given: async () => {
        await setDocumentation();
        await expectSent(documented);
      },
      start: async () => {
        pressWithCtrl('z');
        await nextTask();
      },
      sends: [documented, documented],
    },
  ])('by $by of the user is no conflict', async ({ given, start, sends }) => {
    await show('classic');
    await given?.();
    const held = gate();
    answer = async () => {
      await held.passed;
      return undefined;
    };
    await start();
    await waitFor(() => {
      expect(sent).toHaveLength(sends.length);
    });
    await openEditor();
    held.open();
    await waitFor(() => {
      expect(changes.get(CONCEPT[CLIENT])).toBe(sends.length);
    });
    store();
    await expectSent(...sends, { ...RENAMED, expected: `v-1337-${String(sends.length)}` });
    expect(notices()).toEqual([]);
    expect(names.get(CONCEPT[CLIENT])).toBe(TYPED);
  });

  it('by a Replace of the user that still read is no conflict', async () => {
    await show('classic');
    const read = gate();
    viewReads = read.passed;
    await replaceName();
    await openEditor();
    read.open();
    await waitFor(() => {
      expect(names.get(CONCEPT[CLIENT])).toBe('Insurer');
    });
    store();
    await expectSent(replaced, { ...RENAMED, expected: 'v-1337-1' });
    expect(notices()).toEqual([]);
    expect(names.get(CONCEPT[CLIENT])).toBe(TYPED);
  });

  it('begins with what the Undo of a Replace leaves that was asked for while that read', async () => {
    await show('classic');
    const read = gate();
    viewReads = read.passed;
    await replaceName();
    pressWithCtrl('z');
    const held = gate();
    answer = async ({ type: sends, ...operation }) => {
      await (sends === 'rename' && 'name' in operation && operation.name === 'Client'
        ? held.passed
        : undefined);
      return undefined;
    };
    read.open();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    viewReads = new Promise(() => undefined);
    await openEditor('Client');
    held.open();
    store();
    await waitFor(() => {
      expect(names.get(CONCEPT[CLIENT])).toBe(TYPED);
    });
    expect(sent).toMatchObject([replaced, { ...RENAMED, name: 'Client' }, RENAMED]);
    expect(notices()).toEqual([]);
  });

  it.each([
    { undone: 'it', by: undefined, begins: 'Client' },
    { undone: 'a name that was given behind it', by: 'Customers', begins: 'Insurer' },
  ])(
    'begins with what an Undo of $undone leaves, asked for while a Replace read, as that is stored',
    async ({ by, begins }) => {
      await show('classic');
      tap(pointIn(CLIENT));
      const field = await screen.findByRole('textbox', { name: 'Name:' });
      const [read, held] = [gate(), gate()];
      viewReads = read.passed;
      await replaceName();
      if (by !== undefined) {
        fireEvent.change(field, { target: { value: by } });
        fireEvent.blur(field);
      }
      pressWithCtrl('z');
      answer = async () => {
        await held.passed;
        return undefined;
      };
      read.open();
      await waitFor(() => {
        expect(sent).toMatchObject([replaced]);
      });
      await openEditor(begins);
      fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
      held.open();
      const given = by === undefined ? [] : [{ ...RENAMED, name: by }];
      await expectSent(replaced, ...given, { ...RENAMED, name: begins });
      expect(notices()).toEqual([]);
      expect(names.get(CONCEPT[CLIENT])).toBe(begins);
    },
  );

  it('begins with the name that a Replace left before the view has read it, and meets no conflict', async () => {
    await show('classic');
    answer = () => {
      viewReads = new Promise(() => undefined);
      return undefined;
    };
    await replaceName();
    await waitFor(() => {
      expect(names.get(CONCEPT[CLIENT])).toBe('Insurer');
    });
    await openEditor('Insurer');
    store();
    await waitFor(() => {
      expect(names.get(CONCEPT[CLIENT])).toBe(TYPED);
    });
    expect(sent).toMatchObject([replaced, { ...RENAMED, expected: 'v-1337-1' }]);
    expect(notices()).toEqual([]);
  });

  it('by someone else who gave it another name, which the view does not show yet, is a conflict', async () => {
    await show('classic');
    names.set(CONCEPT[CLIENT], 'Patron');
    changes.set(CONCEPT[CLIENT], 1);
    await openEditor();
    store();
    await waitFor(() => {
      expect(notices()).toEqual([expect.stringContaining('was changed since it was read')]);
    });
    await expectSent();
    expect(names.get(CONCEPT[CLIENT])).toBe('Patron');
    // The view is read again, as the notice says.
    await waitFor(() => {
      expect(canvas().querySelector(`[data-id="${CLIENT}"]`)?.textContent).toBe('Patron');
    });
  });

  it('by the user is no conflict either when a read of the concept from before it is still under way', async () => {
    await show('classic');
    const read = gate();
    viewReads = read.passed;
    await replaceName();
    const old = gate();
    server.use(
      http.get(
        `*/api/models/${MODEL}/concepts/${CONCEPT[CLIENT]}`,
        async () => {
          const id = CONCEPT[CLIENT];
          const before = { ...client, id, name: names.get(id), version: versionOf(id) };
          await old.passed;
          return HttpResponse.json(before);
        },
        { once: true },
      ),
    );
    await openEditor();
    fireEvent.keyDown(editor() ?? document.body, { key: 'Escape' });
    const held = gate();
    answer = async () => {
      await held.passed;
      return undefined;
    };
    read.open();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await openEditor('Insurer');
    store();
    held.open();
    await nextTask();
    old.open();
    await expectSent(replaced, { ...RENAMED, expected: 'v-1337-1' });
    expect(notices()).toEqual([]);
  });

  it('by someone else is a conflict, whatever they changed', async () => {
    await show('classic');
    await openEditor();
    changes.set(CONCEPT[CLIENT], 1);
    store();
    await expectSent({ ...RENAMED, expected: 'v-1337-0' });
    expect(notices()).toEqual([expect.stringContaining('was changed since it was read')]);
    expect(names.get(CONCEPT[CLIENT])).toBe('Client');
  });
});

describe('the click of the press that ends the edit of a label in the touch shell (#663)', () => {
  it('does not take the text back when the message with "Undo" comes under the finger', async () => {
    await show('touch');
    await edit();
    down(canvas());
    const undo = await screen.findByRole('button', { name: 'Undo' });
    liftOver(canvas(), undo);
    await expectSent(RENAMED);
    expect(screen.getByRole('button', { name: 'Undo' })).toBe(undo);
    // A tap that begins on it takes the text back, as ever.
    tap({ clientX: 200, clientY: 600 }, undo);
    fireEvent.click(undo, { detail: 1 });
    await expectSent(RENAMED, { ...RENAMED, name: 'Client' });
  });

  it('presses the control that the action bar comes over, and no action of the bar', async () => {
    await show('touch');
    await edit();
    const views = screen.getByRole('button', { name: /Choose a View/ });
    down(views);
    const more = await screen.findByRole('button', { name: 'More actions' });
    liftOver(views, more);
    expect(await screen.findByRole('dialog', { name: 'Views' })).toBeDefined();
    expect(screen.queryByRole('menu')).toBeNull();
    await expectSent(RENAMED);
  });
});

describe('the label editor of the touch shell whose view goes (#663)', () => {
  it('stores its text when the user goes to another view without a press', async () => {
    await show('touch');
    await edit();
    await goToOtherView();
    await expectSent(RENAMED);
    expect(notices()).toEqual([]);
  });

  it.each([
    { found: 'as the edit is sent', answered: 1 },
    { found: 'as its version is read', answered: 0 },
  ])('names its text in the notice when its object is found gone $found', async ({ answered }) => {
    await show('touch');
    const gone = () => refusal(404, 'ConceptNotFound');
    if (answered === 0) {
      server.use(http.get(`*/api/models/${MODEL}/concepts/${CONCEPT[CLIENT]}`, gone));
    } else {
      answer = gone;
    }
    await edit();
    await goToOtherView();
    await waitFor(() => {
      expect(notices()).toEqual([dropped(`Label "${TYPED}"`)]);
    });
    await expectSent(...[RENAMED].slice(0, answered));
    expect(notices()).toHaveLength(1);
  });

  it('tells of a refused edit when it was entered at a press, as of any other', async () => {
    await show('touch');
    answer = () => refusal(404, 'ConceptNotFound');
    await edit();
    tap(BACKGROUND);
    await expectSent(RENAMED);
    expect(notices()).toHaveLength(1);
    expect(notices()).not.toEqual([dropped(`Label "${TYPED}"`)]);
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
