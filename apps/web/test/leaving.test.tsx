// @vitest-environment happy-dom

// What was typed or chosen in a field and is not applied yet when the field goes (#571), in both
// shells: it applies once, to what it was typed for, when the user went to something else, and not
// when the field goes for another reason, which a notice tells (`model/leaving.ts`). A field can go before
// it loses the focus, so no test here lets the field be left first, as `fireEvent.blur` would, nor gives
// it the focus, which a press on the diagram would take (#663, `labelEditorEnds.test.tsx`): the touch
// shell gets the press on the figure itself, and the classic panel the selection that such a press makes.
// The order of a real browser is held by the GUI flows of `touch-shell-style.spec.ts` and
// `formatting.spec.ts`.

import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest, ViewContent } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { StrictMode, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { takeDropped } from '../src/editing/droppedTyping.ts';
import {
  EditingProvider,
  useEditingActions,
  useEditingStatus,
} from '../src/editing/EditingContext.tsx';
import { ErrorBoundary } from '../src/ErrorBoundary.tsx';
import { useDraft } from '../src/model/draft.ts';
import { Place } from '../src/model/leaving.ts';
import { navigate } from '../src/routing.ts';
import { endSession, signOut, signOutEverywhere } from '../src/session/session.ts';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type ModelAccess,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import { failReads, notes, returnToWindow, waits } from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { session } from './fixtures/session.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { dropped, notices } from './notices.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { answerNewId, giveNewId, Repair } from './repairId.tsx';
import { endUnderWay } from './underWay.ts';

useLayoutHeight(2000);
useFixtureServer();

const LAYERED = '4056';
const OTHER_VIEW = '3641';
const MODEL = fixtures.MODEL_ID;
const versions = fixtures.views[LAYERED]?.versions ?? {};
const recordedClient = fixtures.concepts['1337'];
if (recordedClient === undefined) {
  throw new Error('The fixtures lack Client');
}
const client = recordedClient;
/** The figures of Client, Insurant, and Claim Registration Service in the Layered View. */
const CLIENT = '4071';
const INSURANT = '4072';
const REGISTRATION = '4079';

const CONCEPT_GONE = { statusCode: 404, message: 'No concept 1337', code: 'ConceptNotFound' };
const OBJECT_GONE = { statusCode: 404, message: 'No object 1337', code: 'ObjectNotFound' };
const CONFLICT = { statusCode: 409, message: 'Changed since', code: 'ConflictingChange' };

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
  server.use(
    http.get('*/api/models/:modelId/views/:viewId/label-preview', () =>
      HttpResponse.json({ text: 'Client', object: { id: CLIENT, name: 'Client' } }),
    ),
    // Client with a property, and any other concept with one, such as those of the other figures.
    http.get(`*/api/models/${MODEL}/concepts/:conceptId`, ({ params }) =>
      HttpResponse.json(
        params.conceptId === client.id
          ? { ...client, properties: [{ key: 'Owner', value: 'Sales' }] }
          : {
              ...client,
              id: params.conceptId,
              name: 'Another',
              version: 'v-another',
              properties: [{ key: 'Owner', value: 'Finance' }],
            },
      ),
    ),
    http.get(`*/api/models/${MODEL}/concepts/:conceptId/:list`, () =>
      HttpResponse.json({ items: [] }),
    ),
    http.get(`*/api/models/${MODEL}/property-values`, () => HttpResponse.json({ values: [] })),
    // Another view, which is empty.
    http.get(`*/api/models/${MODEL}/views/${OTHER_VIEW}`, () => {
      const read = fixtures.views[LAYERED];
      return HttpResponse.json({
        ...read,
        view: { ...read?.view, id: OTHER_VIEW, children: [] },
      });
    }),
  );
});
afterEach(async () => {
  await endUnderWay();
  // What a field that went with the test sent is answered before the next test begins.
  await readsSettled();
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetShell();
});

/** Answers every operation as made, or with an error, and keeps it. */
function operations(error?: { readonly statusCode: number }): Operation[] {
  const sent: Operation[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      return error === undefined
        ? HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation })
        : HttpResponse.json(error, { status: error.statusCode });
    }),
  );
  return sent;
}

/** Waits until nothing is under way that a field could still have asked for. */
async function settled() {
  await readsSettled();
  await readsSettled();
}

async function expectSent(sent: readonly Operation[], ...expected: readonly object[]) {
  await waitFor(() => {
    expect(sent.length).toBeGreaterThanOrEqual(expected.length);
  });
  await settled();
  expect(sent).toHaveLength(expected.length);
  expect(sent).toMatchObject(expected);
}

const type = (field: HTMLElement, value: string) => {
  fireEvent.input(field, { target: { value } });
};

/** The absolute top left of a component of the Layered View, from the fixture. */
function absolute(id: string): { x: number; y: number } {
  const find = (list: unknown, x: number, y: number): { x: number; y: number } | undefined => {
    for (const child of (Array.isArray(list) ? list : []) as Record<string, unknown>[]) {
      const bounds = (child.bounds ?? {}) as { x?: number; y?: number };
      const at = { x: x + (bounds.x ?? 0), y: y + (bounds.y ?? 0) };
      const found = child.id === id ? at : find(child.children, at.x, at.y);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  const view = fixtures.views[LAYERED]?.view as Record<string, unknown> | undefined;
  const at = find(view?.children, 0, 0);
  if (at === undefined) {
    throw new Error(`The Layered View has no ${id}`);
  }
  return at;
}

/** The touch shell at the Layered View, as an editor. */
async function showTouch(page = <App />) {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  const { client: queries } = renderWithProviders(page);
  const svg = await waitFor(() => {
    const found = document.querySelector<SVGSVGElement>(`[data-view="${LAYERED}"] > div > svg`);
    if (found === null) {
      throw new Error('The view does not show yet');
    }
    return found;
  });
  /** A press of the mouse at a point of the view, whose events change the selection at once. */
  const pressAt = (clientX: number, clientY: number, ctrlKey: boolean) => {
    const at = { bubbles: true, button: 0, pointerType: 'mouse', clientX, clientY, ctrlKey };
    act(() => {
      svg.dispatchEvent(new PointerEvent('pointerdown', at));
    });
    act(() => {
      svg.dispatchEvent(new PointerEvent('pointerup', at));
    });
  };
  const sheet = () => screen.getByRole('complementary', { name: 'Details' });
  return {
    queries,
    sheet,
    press: (id: string, { ctrlKey = false } = {}) => {
      const [, dx = '0', dy = '0', k = '1'] =
        /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
          svg.querySelector(':scope > g')?.getAttribute('transform') ?? '',
        ) ?? [];
      const at = absolute(id);
      pressAt((at.x + 20) * Number(k) + Number(dx), (at.y + 8) * Number(k) + Number(dy), ctrlKey);
    },
    pressBackground: () => {
      pressAt(1, 1, false);
    },
    /** Opens the sheet at a tab from the action bar of the selection. */
    openSheet: async (tab: 'Details' | 'Style', of = 'Client') => {
      const bar = await screen.findByRole('toolbar', { name: `Actions of ${of}` });
      fireEvent.click(within(bar).getByRole('button', { name: tab }));
      return sheet();
    },
  };
}

/**
 * Another view opens by its address. A browser tells of it by `popstate` first, as for back, which
 * happy-dom leaves out, and then by `hashchange`.
 */
function openOtherView() {
  window.history.replaceState(null, '', `#/models/${MODEL}/views/${OTHER_VIEW}`);
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  });
  act(() => {
    window.dispatchEvent(new Event('hashchange'));
  });
}

function Choose({
  name,
  selection,
  kept = false,
}: {
  name: string;
  selection: readonly Selected[];
  /** As a view or the model tree tells what is left of the selection, once an object is gone. */
  kept?: boolean;
}) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection, kept);
      }}
    >
      {name}
    </button>
  );
}

const figureOf = (conceptId: string, label: string, id: string): Selected => ({
  id: conceptId,
  kind: 'element',
  type: 'BusinessActor',
  label,
  component: { viewId: LAYERED, id },
});
const clientFigure = figureOf(client.id, 'Client', CLIENT);
const insurantFigure = figureOf('1368', 'Insurant', INSURANT);

/** The messages of the edits that were not made. */
function Notices() {
  const { notices: all } = useEditingStatus();
  return (
    <ul aria-label="Messages">
      {all.map(({ id, text }) => (
        <li key={id}>{text}</li>
      ))}
    </ul>
  );
}

/** The classic panel at a tab of the first selection, with a button that makes the other one. */
async function showClassic(
  tab: string,
  first: readonly Selected[] = [clientFigure],
  other: readonly Selected[] = [insurantFigure],
  left: readonly Selected[] = [],
  beside: ReactNode = null,
) {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      {beside}
      <Choose name="Choose" selection={first} />
      <Choose name="Choose another" selection={other} />
      <Choose name="Choose nothing" selection={[]} />
      <Choose name="Keep what is left" selection={left} kept />
      <PropertiesPanel />
      <Notices />
    </WorkbenchProvider>,
  );
  const press = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
  };
  press('Choose');
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
  return press;
}

const onClient = { target: { kind: 'concept', id: client.id }, expected: client.version };
const onFigure = { target: { kind: 'component', id: CLIENT }, expected: versions[CLIENT] };

interface FieldCase {
  readonly name: string;
  readonly text: string;
  /** What the field shows once someone else changed it (`changedByAnother`). */
  readonly theirs: string;
  /** Where the touch shell and the classic one show it, by the name of its field. */
  readonly touch: { readonly tab: 'Details' | 'Style'; readonly field: string };
  readonly classic: { readonly tab: string; readonly field: string };
  readonly operation: object;
}

/** A field of each kind, with the edit of Client that it makes. */
const FIELDS: readonly FieldCase[] = [
  {
    name: 'a name',
    text: 'Customer',
    theirs: 'Theirs',
    touch: { tab: 'Details', field: 'Name' },
    classic: { tab: 'Main', field: 'Name:' },
    operation: { type: 'rename', name: 'Customer', ...onClient },
  },
  {
    name: 'a text of several lines',
    text: 'Who buys.\nAnd pays.',
    theirs: 'Theirs',
    touch: { tab: 'Details', field: 'Documentation' },
    classic: { tab: 'Main', field: 'Documentation:' },
    operation: { type: 'setDocumentation', documentation: 'Who buys.\nAnd pays.', ...onClient },
  },
  {
    name: 'a property value',
    text: 'Marketing',
    theirs: 'Theirs',
    touch: { tab: 'Details', field: 'Value of Owner' },
    classic: { tab: 'Properties', field: 'Property value' },
    operation: { type: 'setProperty', index: 0, value: 'Marketing', ...onClient },
  },
  {
    name: 'a number',
    text: '100',
    theirs: '10',
    touch: { tab: 'Style', field: 'Fill Opacity' },
    classic: { tab: 'Appearance', field: 'Fill Opacity' },
    operation: { type: 'setFormat', formats: { alpha: 100 }, ...onFigure },
  },
  {
    name: 'a colour of an open picker',
    text: '#123456',
    theirs: '#00ff00',
    touch: { tab: 'Style', field: 'Fill Colour' },
    classic: { tab: 'Appearance', field: 'Choose Fill Colour' },
    operation: { type: 'setFormat', formats: { fillColor: '#123456' }, ...onFigure },
  },
  {
    name: 'a label expression',
    text: '${type}',
    theirs: 'Theirs',
    touch: { tab: 'Style', field: 'Label Expression' },
    classic: { tab: 'Label', field: 'Label Expression' },
    operation: { type: 'setLabelExpression', expression: '${type}', ...onFigure },
  },
];

describe.each(FIELDS)('$name that is typed when its field goes (#571)', (each) => {
  /** Types it for Client in the touch shell. */
  async function typedInTouch() {
    const sent = operations();
    const shown = await showTouch();
    shown.press(CLIENT);
    const sheet = await shown.openSheet(each.touch.tab);
    const field = await within(sheet).findByLabelText(each.touch.field);
    type(field, each.text);
    expect(field).toHaveProperty('value', each.text);
    return { ...shown, sent, field };
  }

  it('applies once to its object at a press on another figure in the touch shell', async () => {
    const { sent, press, sheet, field } = await typedInTouch();
    press(INSURANT);
    expect(field.isConnected).toBe(false);
    await expectSent(sent, each.operation);
    expect(notices()).toEqual([]);
    // The other figure shows its own value, and nothing is left for it when it goes too.
    expect((await within(sheet()).findByLabelText(each.touch.field)).isConnected).toBe(true);
    expect(within(sheet()).getByLabelText(each.touch.field)).not.toHaveProperty('value', each.text);
    press(REGISTRATION);
    await expectSent(sent, each.operation);
  });

  it('applies once to its object at a press on the background in the touch shell', async () => {
    const { sent, pressBackground, field } = await typedInTouch();
    pressBackground();
    expect(field.isConnected).toBe(false);
    await expectSent(sent, each.operation);
  });

  it('applies once to its object when another view opens in the touch shell', async () => {
    const { sent, field } = await typedInTouch();
    // The typing takes its entry of back in the history in a later task.
    await act(() => Promise.resolve());
    openOtherView();
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await expectSent(sent, each.operation);
  });

  it('applies once to its object when the classic shell takes the place of the touch shell', async () => {
    const { sent, field } = await typedInTouch();
    act(() => {
      switchShell('classic');
    });
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await expectSent(sent, each.operation);
  });

  /** Types it for Client in the classic shell. */
  async function typedInClassic() {
    const sent = operations();
    const press = await showClassic(each.classic.tab);
    if (each.classic.tab === 'Properties') {
      fireEvent.doubleClick(await screen.findByRole('cell', { name: 'Sales' }));
    }
    const field = await screen.findByLabelText(each.classic.field);
    type(field, each.text);
    expect(field).toHaveProperty('value', each.text);
    return { sent, press, field };
  }

  it.each(['Choose another', 'Choose nothing'])(
    'applies once to its object in the classic shell (%s)',
    async (other) => {
      const { sent, press, field } = await typedInClassic();
      press(other);
      expect(field.isConnected).toBe(false);
      await expectSent(sent, each.operation);
      press('Choose');
      await settled();
      press(other);
      await expectSent(sent, each.operation);
      expect(notices()).toEqual([]);
    },
  );

  it('applies once to its object at another tab, in both shells', async () => {
    const { sent, field } = await typedInTouch();
    const other = each.touch.tab === 'Style' ? 'Details' : 'Style';
    const sheet = screen.getByRole('complementary', { name: 'Details' });
    fireEvent.click(within(sheet).getByRole('button', { name: other }));
    expect(field.isConnected).toBe(false);
    await expectSent(sent, each.operation);
    cleanup();

    const classic = await typedInClassic();
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    expect(classic.field.isConnected).toBe(false);
    await expectSent(classic.sent, each.operation);
  });

  describe.each(['touch', 'classic'])(
    'in the %s shell, as its panel cannot be read again (#596)',
    (shell) => {
      /** Types it and has the panel wait, which the field does with it; `left` as the user leaves it so. */
      async function typedAsReadsFail({ left }: { readonly left: boolean }) {
        const { sent, field, press } = await (shell === 'touch'
          ? typedInTouch()
          : typedInClassic());
        field.focus();
        const answer = failReads(/\/(concepts|views)\/\d+$/);
        await returnToWindow();
        expect(notes()).toEqual(['The app-api is starting']);
        expect(waits(field)).toBe(true);
        if (left) {
          // Whatever ends a typing.
          fireEvent.keyDown(field, { key: 'Enter' });
          fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
          fireEvent.change(field);
          fireEvent.blur(field);
        }
        expect(field).toHaveProperty('value', each.text);
        await expectSent(sent);
        return {
          sent,
          field,
          answer: async () => {
            answer();
            await returnToWindow();
            expect(notes()).toEqual([]);
          },
          goOn: () => {
            press(shell === 'touch' ? INSURANT : 'Choose another');
            expect(field.isConnected).toBe(false);
          },
        };
      }
      const field = shell === 'touch' ? each.touch.field : each.classic.field;
      const told = [
        dropped(`${field.replace(/^Choose |:$/g, '')} "${each.text.replaceAll('\n', ' ')}"`),
      ];

      it.each([true, false])(
        'is dropped as the user goes on before the answer (left: %s)',
        async (left) => {
          const { sent, goOn } = await typedAsReadsFail({ left });
          goOn();
          await expectSent(sent);
          expect(notices()).toEqual(told);
        },
      );

      it('applies once with the answer when it was left', async () => {
        const { sent, answer, goOn } = await typedAsReadsFail({ left: true });
        await answer();
        await expectSent(sent, each.operation);
        goOn();
        await expectSent(sent, each.operation);
        expect(notices()).toEqual([]);
      });

      it('is dropped with the answer when it was left and someone else changed the value', async () => {
        const { sent, answer, goOn } = await typedAsReadsFail({ left: true });
        changedByAnother();
        await answer();
        expect(notices()).toEqual(told);
        // A cell of the classic table shows the value once its editor is gone.
        const shows = screen.queryByLabelText<HTMLInputElement>(field)?.value;
        expect(shows ?? screen.getByRole('cell', { name: each.theirs }).textContent).toBe(
          each.theirs,
        );
        goOn();
        await expectSent(sent);
        expect(notices()).toEqual(told);
      });

      it('goes on being typed in when it was not left, and applies as the user goes on', async () => {
        const { sent, field: typed, answer, goOn } = await typedAsReadsFail({ left: false });
        await answer();
        expect(waits(typed)).toBe(false);
        expect(typed).toHaveProperty('value', each.text);
        await expectSent(sent);
        goOn();
        await expectSent(sent, each.operation);
        expect(notices()).toEqual([]);
      });
    },
  );

  it('applies once when its field is left in the render in which it goes, in the classic shell', async () => {
    const { sent, press, field } = await typedInClassic();
    act(() => {
      fireEvent.blur(field);
      press('Choose another');
    });
    expect(field.isConnected).toBe(false);
    await expectSent(sent, each.operation);
  });
});

/** Someone else changed the value of each of the fields for Client, or of those of another figure. */
function changedByAnother(figure = CLIENT) {
  const theirs = {
    alpha: 10,
    fillColor: '#00ff00',
    features: [{ eClass: 'Feature', name: 'labelExpression', value: 'Theirs' }],
  };
  server.use(
    http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () =>
      HttpResponse.json({
        ...client,
        name: 'Theirs',
        documentation: 'Theirs',
        properties: [{ key: 'Owner', value: 'Theirs' }],
        version: 'v-theirs',
      }),
    ),
    http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () => {
      const read = JSON.parse(
        JSON.stringify(fixtures.views[LAYERED]),
        (_key, value: { readonly id?: unknown } | null) =>
          value?.id === figure ? { ...value, ...theirs } : value,
      ) as ViewContent;
      return HttpResponse.json({ ...read, versions: { ...versions, [figure]: 'v-theirs' } });
    }),
  );
}

/** A default colour of the model in its sheet of the touch shell. */
async function lineColourOfModel() {
  await showTouch();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Model Properties' }));
  const sheet = within(await screen.findByRole('dialog', { name: fixtures.model.name }));
  return sheet.findByLabelText<HTMLInputElement>('Element line colour');
}

/** The user may only read the model from now on, which the event stream tells. */
function mayOnlyRead() {
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
    ),
  );
  act(() => {
    FakeEventSource.opened.at(-1)?.emit('access', {});
  });
}

/** The user may not read the open model any more, which the event stream tells. */
function losesAccess(model = MODEL) {
  const refused = { statusCode: 403, message: 'No access', code: 'Forbidden' };
  server.use(http.get(`*/api/models/${model}`, () => HttpResponse.json(refused, { status: 403 })));
  act(() => {
    FakeEventSource.opened.at(-1)?.emit('access', {});
  });
}

describe('what leaves nothing behind when a field goes (#571)', () => {
  /** A field of Client's sheet in the touch shell. */
  async function fieldOfClient(tab: 'Details' | 'Style', name: string) {
    const shown = await showTouch();
    shown.press(CLIENT);
    const sheet = await shown.openSheet(tab);
    return { ...shown, field: await within(sheet).findByLabelText<HTMLInputElement>(name) };
  }

  it.each([
    { what: 'an empty number', tab: 'Style', name: 'Fill Opacity', texts: [''] },
    { what: 'a fraction', tab: 'Style', name: 'Fill Opacity', texts: ['1.9'] },
    { what: 'a number typed back', tab: 'Style', name: 'Fill Opacity', texts: ['25', '255'] },
    { what: 'a name typed back', tab: 'Details', name: 'Name', texts: ['Cl', 'Client'] },
  ] as const)('$what makes no edit', async ({ tab, name, texts }) => {
    const sent = operations();
    const { press, field } = await fieldOfClient(tab, name);
    texts.forEach((text) => {
      type(field, text);
    });
    press(INSURANT);
    await expectSent(sent);
    cleanup();

    // Nor is anything lost with it, so no notice tells of it.
    const again = await fieldOfClient(tab, name);
    texts.forEach((text) => {
      type(again.field, text);
    });
    deleted({ figures: [CLIENT] });
    await waitFor(() => {
      expect(again.field.isConnected).toBe(false);
    });
    await expectSent(sent);
    expect(notices()).toEqual([]);
  });

  it('a number beyond the bounds applies as the nearest one', async () => {
    const sent = operations();
    const { press, field } = await fieldOfClient('Style', 'Fill Opacity');
    type(field, '-5');
    press(INSURANT);
    await expectSent(sent, { formats: { alpha: 0 }, ...onFigure });
  });

  it.each([
    { tab: 'Details', name: 'Name', text: 'Customer', stored: client.name },
    { tab: 'Details', name: 'Documentation', text: 'Who buys.', stored: client.documentation },
    { tab: 'Details', name: 'Value of Owner', text: 'Marketing', stored: 'Sales' },
    { tab: 'Style', name: 'Fill Opacity', text: '100', stored: '255' },
    { tab: 'Style', name: 'Label Expression', text: '${type}', stored: '' },
  ] as const)(
    'Escape gives up what is typed in $name, not the composition of a character',
    async ({ tab, name, text, stored }) => {
      const sent = operations();
      const { press, field } = await fieldOfClient(tab, name);
      type(field, text);
      fireEvent.keyDown(field, { key: 'Escape', keyCode: 229, isComposing: true });
      expect(field.value).toBe(text);
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(field.value).toBe(stored);
      press(INSURANT);
      await expectSent(sent);
      expect(notices()).toEqual([]);
    },
  );

  it('Enter applies the text, and the field that goes before the answer does not again', async () => {
    const sent = operations();
    const { press, field } = await fieldOfClient('Details', 'Name');
    type(field, 'Customer');
    fireEvent.keyDown(field, { key: 'Enter' });
    press(INSURANT);
    await expectSent(sent, { type: 'rename', name: 'Customer', ...onClient });
  });

  it('tells nothing of a text that was entered, when its field goes by itself before the answer', async () => {
    const sent = operations();
    const press = await showClassic('Main', [clientFigure], [], [insurantFigure]);
    const field = await screen.findByLabelText('Name:');
    type(field, 'Customer');
    fireEvent.keyDown(field, { key: 'Enter' });
    press('Keep what is left');
    expect(field.isConnected).toBe(false);
    await expectSent(sent, { type: 'rename', name: 'Customer', ...onClient });
    expect(notices()).toEqual([]);
  });

  it('Enter is a new line in a text of several lines, and applies it with Ctrl', async () => {
    const sent = operations();
    const { field } = await fieldOfClient('Details', 'Documentation');
    type(field, 'Who buys.');
    fireEvent.keyDown(field, { key: 'Enter' });
    await expectSent(sent);
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await expectSent(sent, { type: 'setDocumentation', documentation: 'Who buys.', ...onClient });
  });

  it.each([
    { how: 'the user goes', goes: undefined },
    { how: 'its object is deleted', goes: { figures: [CLIENT] } },
  ])('a text that a refusal gave back is not sent or told of again when $how', async ({ goes }) => {
    const sent = operations(recorded.fixedFolderError);
    const { press, field } = await fieldOfClient('Details', 'Name');
    type(field, 'Customer');
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findByRole('alert');
    expect(field.value).toBe('Customer');
    // Escape gives up a typing only.
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe('Customer');
    if (goes === undefined) {
      press(INSURANT);
    } else {
      deleted(goes);
    }
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await expectSent(sent, { type: 'rename', name: 'Customer' });
    expect(notices()).toEqual([expect.stringContaining('Rename was not done')]);
  });

  it.each([
    { way: 'the button of a sheet over the page', applies: true },
    { way: 'Escape in a sheet over the page', applies: false },
  ])('$way closes it (applies: $applies)', async ({ applies }) => {
    const sent = operations();
    await showTouch();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Model Properties' }));
    const sheet = await screen.findByRole('dialog', { name: fixtures.model.name });
    const field = await within(sheet).findByLabelText<HTMLInputElement>('Name');
    type(field, 'Another model');
    if (applies) {
      fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    } else {
      fireEvent.keyDown(field, { key: 'Escape' });
    }
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await expectSent(sent, ...(applies ? [{ type: 'rename', name: 'Another model' }] : []));
  });

  it('a user who may only read by the time of closing a sheet over the page is told that', async () => {
    const sent = operations();
    await showTouch();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Model Properties' }));
    const sheet = await screen.findByRole('dialog', { name: fixtures.model.name });
    const field = await within(sheet).findByLabelText<HTMLInputElement>('Name');
    type(field, 'Another model');
    mayOnlyRead();
    await waitFor(() => {
      expect(field.readOnly).toBe(true);
    });
    // The field stays with its text, so the press leaves it first, which enters the text.
    fireEvent.blur(field);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    expect(notices()).toEqual(['You may read this model, not change it.']);
    await expectSent(sent);
  });

  it('the access of that moment decides, also when it changes in the render in which the user goes', async () => {
    const sent = operations();
    const rename = { type: 'rename', ...onClient, name: 'Customer' } as Operation;
    function Field() {
      const { run } = useEditingActions();
      const { draft, change } = useDraft('Name:', 'Client', '', () => void run('Rename', rename));
      return (
        <input
          value={draft}
          onChange={(event) => {
            change(event.currentTarget.value);
          }}
        />
      );
    }
    const queries = new QueryClient();
    const at = (place: string, canEdit: boolean, shows = place === 'here') => (
      // As the app runs while it is developed: every effect ends once and begins again.
      <StrictMode>
        <QueryClientProvider client={queries}>
          <EditingProvider modelId={MODEL} canEdit={canEdit}>
            <Notices />
            <Place at={place}>{shows ? <Field /> : null}</Place>
          </EditingProvider>
        </QueryClientProvider>
      </StrictMode>
    );
    const { rerender } = render(at('here', true));
    type(screen.getByRole('textbox'), 'Customer');
    rerender(at('there', false));
    expect(notices()).toEqual([dropped('Name "Customer"')]);
    await expectSent(sent);
    rerender(at('here', true));
    type(screen.getByRole('textbox'), 'Customer');
    rerender(at('there', true));
    await expectSent(sent, rename);
    expect(notices()).toHaveLength(1);
    // And one that goes where the user stays is told of once.
    rerender(at('here', true));
    rerender(at('here', true, false));
    rerender(at('here', true));
    expect(notices()).toHaveLength(1);
    type(screen.getByRole('textbox'), 'Customer');
    rerender(at('here', true, false));
    expect(notices().slice(1)).toEqual([dropped('Name "Customer"')]);
    await expectSent(sent, rename);
  });
});

describe('what was left in a panel that could not be read again (#596)', () => {
  const nameAs = (name: string) => {
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () =>
        HttpResponse.json({ ...client, name, version: `v of ${name}` }),
      ),
    );
  };
  /** Renames an object from outside the panel, which its own button does. */
  function Rename({ id, name }: { id: string; name: string }) {
    const { run } = useEditingActions();
    return (
      <button
        type="button"
        onClick={() => {
          const target = { kind: 'concept', id } as const;
          void run('Rename', { type: 'rename', target, name, expected: client.version });
        }}
      >
        Rename {id}
      </button>
    );
  }
  /**
   * A text typed in the Name of Client as the read of the concept fails, and left; `before` is what
   * happens in the field until then.
   */
  async function leftName(before: (field: HTMLInputElement) => unknown = () => undefined) {
    const sent = operations();
    const press = await showClassic('Main', undefined, undefined, undefined, [
      <Rename key="client" id={client.id} name="Payer" />,
      <Rename key="another" id="1368" name="Holder" />,
    ]);
    const field = await screen.findByLabelText<HTMLInputElement>('Name:');
    await before(field);
    type(field, 'Customer');
    const answer = failReads(/\/concepts\/\d+$/);
    await returnToWindow();
    expect(waits(field)).toBe(true);
    fireEvent.blur(field);
    return { sent, press, field, answer };
  }
  /** Has the next edit wait for its answer. */
  function holdEdit() {
    const { passed, open } = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', () => passed.then(() => undefined), {
        once: true,
      }),
    );
    return open;
  }

  it.each([
    {
      which: 'stored since the field was opened',
      then: 'applies',
      name: 'Payer',
      before: async (field: HTMLInputElement) => {
        nameAs('Payer');
        changedElsewhere('rename');
        await waitFor(() => {
          expect(field.value).toBe('Payer');
        });
      },
    },
    {
      which: 'that the field showed as the typing began',
      then: 'is dropped',
      name: 'Theirs',
      before: async (field: HTMLInputElement) => {
        type(field, 'Cus');
        nameAs('Theirs');
        changedElsewhere('rename');
        await settled();
      },
    },
  ])('$then with the answer by the name $which', async ({ then, name, before }) => {
    const { sent, field, answer } = await leftName(before);
    sent.length = 0;
    nameAs(name);
    answer();
    await returnToWindow();
    await expectSent(sent, ...(then === 'applies' ? [{ name: 'Customer' }] : []));
    expect(notices()).toEqual(then === 'applies' ? [] : [dropped('Name "Customer"')]);
    expect(field.value).toBe(name);
  });

  it('is sent at the version that it was typed on, also when something else of its object changed', async () => {
    const { answer } = await leftName();
    const sent = operations(CONFLICT);
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () =>
        HttpResponse.json({ ...client, documentation: 'Theirs', version: 'v-theirs' }),
      ),
    );
    answer();
    await returnToWindow();
    await expectSent(sent, { type: 'rename', name: 'Customer', ...onClient });
    expect(notices()).toEqual([expect.stringContaining('was changed since it was read')]);
  });

  it.each(['back', 'Escape'])(
    'is dropped with the notice by %s in the touch shell',
    async (key) => {
      const sent = operations();
      const { press, openSheet } = await showTouch();
      press(CLIENT);
      const sheet = within(await openSheet('Details'));
      for (const [name, text] of [
        ['Name', 'Customer'],
        ['Value of Owner', 'Marketing'],
      ] as const) {
        const field = await sheet.findByLabelText<HTMLInputElement>(name);
        const before = field.value;
        type(field, text);
        const answer = failReads(/\/(concepts|views)\/\d+$/);
        await returnToWindow();
        fireEvent.keyDown(field, { key: 'Enter' });
        if (key === 'Escape') {
          fireEvent.keyDown(field, { key });
        } else {
          await act(async () => {
            window.history.back();
            await new Promise((moved) => {
              setTimeout(moved, 20);
            });
          });
        }
        expect(field.value).toBe(before);
        expect(notices()).toContain(dropped(`${name} "${text}"`));
        answer();
        await returnToWindow();
      }
      expect(notices()).toHaveLength(2);
      await expectSent(sent);
    },
  );

  it('applies over the name that was applied just before the read failed', async () => {
    const sent = operations();
    await showClassic('Main');
    const field = await screen.findByLabelText<HTMLInputElement>('Name:');
    const store = holdEdit();
    type(field, 'Payer');
    fireEvent.keyDown(field, { key: 'Enter' });
    type(field, 'Customer');
    const answer = failReads(/\/concepts\/\d+$/);
    store();
    await waitFor(() => {
      expect(waits(field)).toBe(true);
    });
    fireEvent.blur(field);
    nameAs('Payer');
    answer();
    await returnToWindow();
    await expectSent(sent, { name: 'Payer' }, { name: 'Customer' });
    expect(notices()).toEqual([]);
  });

  it('gives way to a newer edit of the user that is not stored yet as the panel is read again', async () => {
    const { sent, press, field, answer } = await leftName();
    const store = holdEdit();
    press(`Rename ${client.id}`);
    answer();
    await returnToWindow();
    expect(waits(field)).toBe(false);
    expect(field.value).toBe('Customer');
    nameAs('Payer');
    store();
    await expectSent(sent, { type: 'rename', name: 'Payer' });
    expect(field.value).toBe('Payer');
    expect(notices()).toEqual([dropped('Name "Customer"')]);
  });

  it('waits for an edit of another object that is under way, and is typed on or left behind meanwhile', async () => {
    // It applies once that edit is stored and read.
    const first = await leftName();
    let store = holdEdit();
    first.press('Rename 1368');
    first.answer();
    await returnToWindow();
    expect(first.sent).toEqual([]);
    store();
    await expectSent(first.sent, { name: 'Holder' }, { name: 'Customer' });
    cleanup();

    // Typed on meanwhile, it is no longer one that was left.
    const second = await leftName();
    store = holdEdit();
    second.press('Rename 1368');
    second.answer();
    await returnToWindow();
    type(second.field, 'Customers');
    store();
    await expectSent(second.sent, { name: 'Holder' });
    expect(second.field.value).toBe('Customers');
    second.press('Choose another');
    await expectSent(second.sent, { name: 'Holder' }, { name: 'Customers' });
    expect(notices()).toEqual([]);
    cleanup();

    // As the user goes on meanwhile, the same decides: here, someone else renamed it.
    const third = await leftName();
    store = holdEdit();
    third.press('Rename 1368');
    third.answer();
    nameAs('Theirs');
    await returnToWindow();
    third.press('Choose another');
    expect(notices()).toEqual([dropped('Name "Customer"')]);
    store();
    await expectSent(third.sent, { name: 'Holder' });
  });

  it('is dropped with the answer when the user may only read by then', async () => {
    const sent = operations();
    const shown = (access: ModelAccess) => (
      <WorkbenchProvider access={access} modelId={MODEL}>
        <Choose name="Choose" selection={[clientFigure]} />
        <PropertiesPanel />
        <Notices />
      </WorkbenchProvider>
    );
    const { client: queries, rerender } = renderWithProviders(shown(OWNER));
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    const field = await screen.findByLabelText<HTMLInputElement>('Name:');
    type(field, 'Customer');
    const answer = failReads(/\/concepts\/\d+$/);
    await returnToWindow();
    fireEvent.blur(field);
    rerender(
      <QueryClientProvider client={queries}>
        {shown({ role: 'reader', manage: false })}
      </QueryClientProvider>,
    );
    expect(field.value).toBe('Customer');
    expect(notices()).toEqual([]);
    answer();
    await returnToWindow();
    expect(notices()).toEqual([dropped('Name "Customer"')]);
    expect(field.value).toBe('Client');
    await expectSent(sent);
  });

  it('is dropped with the answer when only the app-api finds that the object is gone', async () => {
    const { answer } = await leftName();
    const sent = operations(OBJECT_GONE);
    answer();
    await returnToWindow();
    await expectSent(sent, { type: 'rename', name: 'Customer' });
    expect(notices()).toEqual([dropped('Name "Customer"')]);
  });

  it.each([404, 403])('is dropped once when the next answer is a %d', async (status) => {
    const { sent, press, field } = await leftName();
    failReads(/\/concepts\/\d+$/, () => HttpResponse.json(CONCEPT_GONE, { status }));
    await returnToWindow();
    expect(field.isConnected).toBe(false);
    press('Choose another');
    await expectSent(sent);
    expect(notices()).toEqual([dropped('Name "Customer"')]);
  });

  it('says nothing of a field in which nothing is typed, and which then follows what is stored', async () => {
    const sent = operations();
    const press = await showClassic('Main');
    const field = await screen.findByLabelText<HTMLInputElement>('Name:');
    type(field, 'Clien');
    type(field, 'Client');
    const answer = failReads(/\/concepts\/\d+$/);
    await returnToWindow();
    fireEvent.blur(field);
    answer();
    nameAs('Theirs');
    await returnToWindow();
    expect(field.value).toBe('Theirs');
    failReads(/\/concepts\/\d+$/);
    await returnToWindow();
    press('Choose another');
    await expectSent(sent);
    expect(notices()).toEqual([]);
  });

  it('shows a number again at once in place of a text that is none', async () => {
    const sent = operations();
    await showClassic('Appearance');
    const field = await screen.findByLabelText<HTMLInputElement>('Fill Opacity');
    type(field, '');
    failReads(/\/views\/\d+$/);
    await returnToWindow();
    fireEvent.change(field);
    expect(field.value).toBe('255');
    await expectSent(sent);
    expect(notices()).toEqual([]);
  });
});

describe('what is typed for several objects (#571)', () => {
  const both = (operation: object) => ({
    type: 'compound',
    operations: [CLIENT, INSURANT].map((id) => ({
      ...operation,
      target: { kind: 'component', id },
      expected: versions[id],
    })),
  });
  const KINDS = [
    {
      name: 'Fill Opacity',
      text: '100',
      operation: { type: 'setFormat', formats: { alpha: 100 } },
    },
    {
      name: 'Fill Colour',
      text: '#123456',
      operation: { type: 'setFormat', formats: { fillColor: '#123456' } },
    },
    {
      name: 'Label Expression',
      text: '${type}',
      operation: { type: 'setLabelExpression', expression: '${type}' },
    },
  ];

  /** Types it for Client and Insurant in the Style tab of the touch shell. */
  async function typedForBoth(name: string, text: string) {
    const shown = await showTouch();
    shown.press(CLIENT);
    await shown.openSheet('Style');
    shown.press(INSURANT, { ctrlKey: true });
    await within(shown.sheet()).findByRole('heading', { name: '2 selected objects' });
    const field = await within(shown.sheet()).findByLabelText<HTMLInputElement>(name);
    field.focus();
    type(field, text);
    return { ...shown, field };
  }

  it.each(KINDS)(
    'applies $name to them, and not to one that is selected as well since',
    async ({ name, text, operation }) => {
      const sent = operations();
      const { press, sheet } = await typedForBoth(name, text);
      press(REGISTRATION, { ctrlKey: true });
      await within(sheet()).findByRole('heading', { name: '3 selected objects' });
      expect(within(sheet()).getByLabelText(name)).not.toHaveProperty('value', text);
      await expectSent(sent, both(operation));
    },
  );

  it.each(
    KINDS.flatMap((kind) => [
      { ...kind, gone: 'another one', deletes: INSURANT, stays: CLIENT },
      { ...kind, gone: 'the one shown', deletes: CLIENT, stays: INSURANT },
    ]),
  )(
    'keeps $name with its focus when another tab deletes $gone, and applies it to the one that is left',
    async ({ name, text, operation, deletes, stays }) => {
      const sent = operations();
      const { press, sheet, field } = await typedForBoth(name, text);
      deleted({ figures: [deletes] });
      await waitFor(() => {
        expect(within(sheet()).queryByRole('heading', { name: '2 selected objects' })).toBeNull();
      });
      await settled();
      expect(field.isConnected).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe(text);
      expect(sent).toEqual([]);

      press(REGISTRATION);
      expect(field.isConnected).toBe(false);
      await expectSent(sent, {
        ...operation,
        target: { kind: 'component', id: stays },
        expected: versions[stays],
      });
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it.each(['touch', 'classic'])(
    'sends a colour that was left at the versions of when it was chosen, in the %s shell (#596)',
    async (shell) => {
      const sent = operations(CONFLICT);
      let field: HTMLElement;
      if (shell === 'touch') {
        ({ field } = await typedForBoth('Fill Colour', '#123456'));
      } else {
        await showClassic('Appearance', [clientFigure, insurantFigure]);
        field = await screen.findByLabelText('Choose Fill Colour');
        type(field, '#123456');
      }
      const answer = failReads(/\/(concepts|views)\/\d+$/);
      await returnToWindow();
      fireEvent.change(field);
      // The one that the control does not show.
      changedByAnother(INSURANT);
      answer();
      await returnToWindow();
      await expectSent(sent, both({ type: 'setFormat', formats: { fillColor: '#123456' } }));
      expect(notices()).toEqual([expect.stringContaining('was changed since it was read')]);
    },
  );

  it.each([
    { tab: 'Appearance', name: 'Fill Opacity', text: '100', operation: KINDS[0]?.operation },
    { tab: 'Label', name: 'Label Expression', text: '${type}', operation: KINDS[2]?.operation },
    {
      tab: 'Main',
      name: 'Name:',
      text: 'Customer',
      operation: { type: 'rename', name: 'Customer', ...onClient },
    },
  ])(
    'keeps the $tab field of the classic shell too, but with the object that it shows',
    async ({ tab, name, text, operation }) => {
      const sent = operations();
      const pair = [clientFigure, insurantFigure];
      const press = await showClassic(tab, pair, [], [clientFigure]);
      const field = await screen.findByLabelText<HTMLInputElement>(name);
      field.focus();
      type(field, text);
      press('Keep what is left');
      await settled();
      expect(field.isConnected).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe(text);
      expect(sent).toEqual([]);
      press('Choose another');
      await expectSent(sent, { ...onFigure, ...operation });
      cleanup();

      // The panel is that of the first object, and goes with it.
      const again = operations();
      const choose = await showClassic(tab, pair, [], [insurantFigure]);
      const first = await screen.findByLabelText<HTMLInputElement>(name);
      type(first, text);
      choose('Keep what is left');
      expect(first.isConnected).toBe(false);
      expect(notices()).toEqual([dropped(`${name.replace(':', '')} "${text}"`)]);
      await screen.findByLabelText(name);
      choose('Choose another');
      await expectSent(again);
    },
  );

  it('gives a name up with the object shown, also when what was read of the next one shows at once', async () => {
    const sent = operations();
    const pair = [clientFigure, insurantFigure];
    const press = await showClassic('Main', pair, [insurantFigure], [insurantFigure]);
    press('Choose another');
    const name = () => screen.findByLabelText('Name:');
    await waitFor(async () => {
      expect(await name()).toHaveProperty('value', 'Another');
    });
    press('Choose');
    await waitFor(async () => {
      expect(await name()).toHaveProperty('value', client.name);
    });
    type(await name(), 'Cus');
    press('Keep what is left');
    // Its version is not the one that the name was typed at.
    expect(screen.getByLabelText('Name:')).toHaveProperty('value', 'Another');
    press('Choose nothing');
    await expectSent(sent);
  });

  it('leaves the same objects too when the user selects them again after one of them was gone', async () => {
    const sent = operations();
    const press = await showClassic('Main', [clientFigure], [insurantFigure], [insurantFigure]);
    press('Keep what is left');
    type(await screen.findByLabelText('Name:'), 'Payer');
    press('Choose');
    await expectSent(sent, { type: 'rename', name: 'Payer', target: { id: insurantFigure.id } });
  });

  it.each(['left', 'entered'])(
    'applies a property value to the concepts that are left when it is %s',
    async (how) => {
      const sent = operations();
      const pair = [clientFigure, insurantFigure];
      const press = await showClassic('Properties', pair, [], [clientFigure]);
      fireEvent.doubleClick(await screen.findByRole('cell', { name: '(multiple values)' }));
      const field = await screen.findByLabelText<HTMLInputElement>('Property value');
      type(field, 'Marketing');
      press('Keep what is left');
      await settled();
      expect(field.isConnected).toBe(true);
      expect(field.value).toBe('Marketing');
      if (how === 'left') {
        press('Choose another');
      } else {
        fireEvent.keyDown(field, { key: 'Enter' });
      }
      await expectSent(sent, { type: 'setProperty', index: 0, value: 'Marketing', ...onClient });
      expect(notices()).toEqual([]);
    },
  );

  it.each([
    { how: 'untouched', texts: [] },
    { how: 'emptied', texts: ['Marketing', ''] },
  ])(
    'of a value that shows empty for several, applies only a text of the user ($how)',
    async (each) => {
      const sent = operations();
      const pair = [clientFigure, insurantFigure];
      const press = await showClassic('Properties', pair, []);
      fireEvent.doubleClick(await screen.findByRole('cell', { name: '(multiple values)' }));
      const field = await screen.findByLabelText('Property value');
      each.texts.forEach((text) => {
        type(field, text);
      });
      press('Choose another');
      const emptied = { type: 'setProperty', index: 0, value: '' };
      const both = { type: 'compound', operations: [{ ...emptied, ...onClient }, emptied] };
      await expectSent(sent, ...(each.texts.length === 0 ? [] : [both]));
      expect(notices()).toEqual([]);
    },
  );

  it('applies a label expression to the figure of a concept, and not to another figure of it', async () => {
    const sent = operations();
    const press = await showClassic(
      'Label',
      [clientFigure],
      [{ ...clientFigure, component: { viewId: LAYERED, id: INSURANT } }],
    );
    type(await screen.findByLabelText('Label Expression'), '${type}');
    press('Choose another');
    expect(screen.getByLabelText('Label Expression')).toHaveProperty('value', '');
    await expectSent(sent, { type: 'setLabelExpression', expression: '${type}', ...onFigure });
  });

  /** The versions of concepts as they are now, of which some are gone. */
  function versionsWithout(...gone: readonly string[]) {
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids
            .filter((id) => !gone.includes(id))
            .map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: ids.filter((id) => gone.includes(id)),
        });
      }),
    );
  }
  const registrationFigure = figureOf('521', 'Claim Registration Service', REGISTRATION);
  const renames = (...ids: readonly string[]) =>
    ids.map((id) => ({
      type: 'rename',
      target: { kind: 'concept', id },
      name: 'Customer',
      expected: id === client.id ? client.version : `v-${id}`,
    }));

  it('applies a name to the concepts that it was typed for, also when as many others follow', async () => {
    const sent = operations();
    versionsWithout();
    const press = await showClassic(
      'Main',
      [clientFigure, registrationFigure],
      [clientFigure, insurantFigure],
    );
    type(await screen.findByLabelText('Name:'), 'Customer');
    press('Choose another');
    await expectSent(sent, { type: 'compound', operations: renames(client.id, '521') });
  });

  it.each([
    {
      gone: ['521'],
      sends: { type: 'compound', operations: renames(client.id, insurantFigure.id) },
    },
    { gone: ['521', insurantFigure.id], sends: renames(client.id)[0] ?? {} },
  ])(
    'applies a name to the concepts that are left when some are gone (%#), but not one that is entered',
    async ({ gone, sends }) => {
      const sent = operations();
      versionsWithout(...gone);
      const all = [clientFigure, registrationFigure, insurantFigure];
      const press = await showClassic('Main', all, []);
      type(await screen.findByLabelText('Name:'), 'Customer');
      press('Choose another');
      await expectSent(sent, sends);
      expect(screen.queryByRole('alert')).toBeNull();

      press('Choose');
      const field = await screen.findByLabelText('Name:');
      type(field, 'Customer');
      fireEvent.keyDown(field, { key: 'Enter' });
      await expectSent(sent, sends);
      expect(notices()).toEqual([expect.stringContaining('no longer exists')]);
    },
  );
});

/** Another tab deletes objects: the next reads do not find them. */
function deleted({
  concept = false,
  figures,
  after,
}: {
  concept?: boolean;
  figures?: readonly string[];
  /** What the read of the view waits for. */
  after?: Promise<void>;
}) {
  if (concept) {
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () =>
        HttpResponse.json(CONCEPT_GONE, { status: 404 }),
      ),
    );
  }
  if (figures !== undefined) {
    const without = (value: unknown): unknown =>
      Array.isArray(value)
        ? value
            .filter((child: { id?: string }) => !figures.includes(child.id ?? ''))
            .map((child: Record<string, unknown>) => ({
              ...child,
              children: without(child.children),
            }))
        : value;
    const read = fixtures.views[LAYERED];
    server.use(
      http.get(`*/api/models/${MODEL}/views/${LAYERED}`, async () => {
        await after;
        return HttpResponse.json({
          ...read,
          view: { ...read?.view, children: without(read?.view.children) },
        });
      }),
    );
  }
  changedElsewhere('delete');
}

/** Tells of a change that another tab made, after which its objects are read again. */
function changedElsewhere(operation: string) {
  act(() => {
    FakeEventSource.opened.at(-1)?.emit('change', {
      lastChange: {
        by: 'https://example.org/user/other',
        at: '2026-12-13T10:00:00.000Z',
        operation,
      },
      operations: [operation],
    });
  });
}

describe('what is typed for an object that is deleted meanwhile (#571)', () => {
  it.each([
    { read: 'its own read', gone: { concept: true } },
    { read: 'its own read and that of its view', gone: { concept: true, figures: [CLIENT] } },
    { read: 'the read of its view', gone: { figures: [CLIENT] } },
  ])('sends nothing, and tells so once, when $read did not find it', async ({ gone }) => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet } = await showTouch();
    press(CLIENT);
    const field = await within(await openSheet('Details')).findByLabelText('Name');
    type(field, 'Customer');
    deleted(gone);
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await expectSent(sent);
    // Nor when the user goes on after that.
    press(INSURANT);
    await expectSent(sent);
    expect(notices()).toEqual([dropped('Name "Customer"')]);
  });

  it('tells of all that goes at once in one notice, on one line and cut when it is long', async () => {
    const { press, openSheet } = await showTouch();
    press(CLIENT);
    const sheet = within(await openSheet('Details'));
    type(await sheet.findByLabelText('Name'), 'Customer');
    type(await sheet.findByLabelText('Documentation'), `Who\n${'x'.repeat(75)}\u{1F600}yz`);
    deleted({ figures: [CLIENT] });
    await waitFor(() => {
      expect(notices()).toEqual([
        dropped(`Name "Customer", Documentation "Who ${'x'.repeat(75)}\u{1F600}…"`),
      ]);
    });
  });

  it.each([
    { kind: 'folder', id: fixtures.tree.items[0]?.id ?? '', code: 'FolderNotFound' },
    { kind: 'view', id: LAYERED, code: 'ViewNotFound' },
  ] as const)('sends nothing for a $kind that a read did not find', async ({ kind, id, code }) => {
    const sent = operations(OBJECT_GONE);
    const selected = { id, kind, type: '', label: '' };
    const press = await showClassic('Main', [selected]);
    const field = await screen.findByLabelText('Documentation:');
    type(field, 'What it holds.');
    const path = kind === 'folder' ? `tree/${id}` : `views/${id}`;
    server.use(
      http.get(`*/api/models/${MODEL}/${path}`, () =>
        HttpResponse.json({ statusCode: 404, message: `No ${kind}`, code }, { status: 404 }),
      ),
    );
    changedElsewhere('delete');
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    press('Choose another');
    await expectSent(sent);
    expect(notices()).toEqual([dropped('Documentation "What it holds."')]);
  });

  it('sends nothing for a figure that left the view', async () => {
    const sent = operations();
    const { press, openSheet, sheet } = await showTouch();
    press(CLIENT);
    type(await within(await openSheet('Style')).findByLabelText('Fill Opacity'), '100');
    deleted({ figures: [CLIENT] });
    await within(sheet()).findByRole('heading', { name: 'Layered View' });
    press(INSURANT);
    await expectSent(sent);
    expect(notices()).toEqual([dropped('Fill Opacity "100"')]);
  });

  it('applies to an object that was brought back, whatever an older read of it answered', async () => {
    const sent = operations();
    const lists = { gone: true };
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}/:list`, () =>
        lists.gone
          ? HttpResponse.json(CONCEPT_GONE, { status: 404 })
          : HttpResponse.json({ items: [] }),
      ),
    );
    // Its relations and views are read by the Analysis tab alone, and keep their error.
    const press = await showClassic('Analysis');
    await screen.findByRole('alert');
    lists.gone = false;
    press('Choose another');
    fireEvent.click(await screen.findByRole('tab', { name: 'Main' }));
    press('Choose');
    await waitFor(() => {
      expect(screen.getByLabelText('Name:')).toHaveProperty('value', client.name);
    });
    type(screen.getByLabelText('Name:'), 'Customer');
    press('Choose another');
    await expectSent(sent, { type: 'rename', name: 'Customer', ...onClient });
  });

  it('tells so too when another view opens, or when it is the last one left of several', async () => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet } = await showTouch();
    press(CLIENT);
    type(await within(await openSheet('Details')).findByLabelText('Name'), 'Customer');
    await act(() => Promise.resolve());
    openOtherView();
    await expectSent(sent, { type: 'rename', name: 'Customer' });
    expect(notices()).toEqual([dropped('Name "Customer"')]);
    cleanup();

    server.use(
      http.get('*/api/models/:modelId/versions', () =>
        HttpResponse.json({ items: [], missing: [insurantFigure.id] }),
      ),
    );
    const again = operations(OBJECT_GONE);
    const choose = await showClassic('Main', [clientFigure, insurantFigure], []);
    type(await screen.findByLabelText('Name:'), 'Customer');
    choose('Choose another');
    await expectSent(again, { type: 'rename', name: 'Customer', ...onClient });
    expect(notices()).toEqual([dropped('Name "Customer"')]);
  });

  it('tells of it for several, which get no edit when the app-api finds that one is gone', async () => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet, sheet } = await showTouch();
    press(CLIENT);
    await openSheet('Style');
    press(INSURANT, { ctrlKey: true });
    await within(sheet()).findByRole('heading', { name: '2 selected objects' });
    type(await within(sheet()).findByLabelText('Fill Opacity'), '100');
    press(REGISTRATION);
    await expectSent(sent, { type: 'compound' });
    expect(screen.getByRole('alert').textContent).toContain('no longer exists');
  });

  it('tells of the text when only the app-api finds that it is gone, and of any other refusal as ever', async () => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet, sheet } = await showTouch();
    press(CLIENT);
    type(await within(await openSheet('Details')).findByLabelText('Name'), 'Customer');
    press(INSURANT);
    await expectSent(sent, { type: 'rename', name: 'Customer', ...onClient });
    expect(notices()).toEqual([dropped('Name "Customer"')]);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    // An edit that is entered is one that the user waits for.
    const field = await within(sheet()).findByLabelText('Name');
    type(field, 'Payer');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect((await screen.findByRole('alert')).textContent).toContain('no longer exists');
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button'));

    const refused = operations(recorded.conflictError);
    type(await within(sheet()).findByLabelText('Name'), 'Holder');
    press(CLIENT);
    await expectSent(refused, { type: 'rename', name: 'Holder' });
    expect(screen.getByRole('alert').textContent).toContain('Rename was not done');
  });
});

describe('a field that goes while the user stays (#571)', () => {
  /** A name typed for Client in the touch shell. */
  async function typedName() {
    const sent = operations();
    const shown = await showTouch();
    shown.press(CLIENT);
    const field = await within(await shown.openSheet('Details')).findByLabelText('Name');
    type(field, 'Cus');
    return { ...shown, sent, field };
  }
  const gone = (field: HTMLElement) =>
    waitFor(() => {
      expect(field.isConnected).toBe(false);
    });

  /** What a read of its concept, or of a part of it, answers from then on, after an edit in another tab. */
  const conceptAnswers = (part: '' | '/relations', status: number, message: string) => {
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}${part}`, () =>
        HttpResponse.json({ statusCode: status, message, code: 'Unread' }, { status }),
      ),
    );
    changedElsewhere('rename');
  };

  it('stays with its focus when a read of its panel gets no answer (#596)', async () => {
    const { sent, field, sheet } = await typedName();
    field.focus();
    conceptAnswers('/relations', 503, 'Not now');
    await within(sheet()).findByText(/until it is read again: Not now$/);
    expect(document.activeElement).toBe(field);
    expect(field).toHaveProperty('value', 'Cus');
    await expectSent(sent);
  });

  it('sends nothing when a read of its panel answers that its object is gone', async () => {
    const { sent, field, press, sheet } = await typedName();
    conceptAnswers('', 404, 'No concept 1337');
    await gone(field);
    expect(within(sheet()).getByRole('alert').textContent).toContain('No concept 1337');
    press(INSURANT);
    await expectSent(sent);
    expect(notices()).toEqual([dropped('Name "Cus"')]);
  });

  it.each(FIELDS.filter(({ classic }) => classic.tab === 'Appearance'))(
    'does not hear $name that the browser reports as it takes the field off the page',
    async ({ classic, touch, text, operation }) => {
      // As Chromium does for the field that holds the focus.
      const remove = Object.getOwnPropertyDescriptor(Node.prototype, 'removeChild')?.value as (
        this: Node,
        child: Node,
      ) => Node;
      const reports = vi.spyOn(Node.prototype, 'removeChild').mockImplementation(function (
        this: Node,
        child: Node,
      ) {
        document.activeElement?.dispatchEvent(new Event('change', { bubbles: true }));
        return remove.call(this, child);
      });
      const sent = operations();
      const press = await showClassic(classic.tab);
      const typed = async () => {
        const field = await screen.findByLabelText(classic.field);
        field.focus();
        type(field, text);
        reports.mockClear();
        return field;
      };
      await typed();
      press('Choose another');
      expect(reports).toHaveBeenCalled();
      await expectSent(sent, operation);

      press('Choose');
      const field = await typed();
      server.use(
        http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () =>
          HttpResponse.json(
            { statusCode: 404, message: 'No view', code: 'ViewNotFound' },
            { status: 404 },
          ),
        ),
      );
      changedElsewhere('setFormat');
      await gone(field);
      expect(reports).toHaveBeenCalled();
      await expectSent(sent, operation);
      expect(notices()).toEqual([dropped(`${touch.field} "${text}"`)]);
    },
  );

  it('sends nothing, and tells so, when the user may only read from then on', async () => {
    const { sent, field, press } = await typedName();
    mayOnlyRead();
    await gone(field);
    press(INSURANT);
    await expectSent(sent);
    expect(notices()).toEqual([dropped('Name "Cus"')]);
  });

  it('sends nothing when the view that it lies over leaves the model', async () => {
    const { sent, field } = await typedName();
    server.use(
      http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () =>
        HttpResponse.json(
          { statusCode: 404, message: 'No view', code: 'ViewNotFound' },
          { status: 404 },
        ),
      ),
    );
    changedElsewhere('delete');
    await gone(field);
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}`);
    });
    await expectSent(sent);
    expect(notices().sort()).toEqual(['The view no longer exists.', dropped('Name "Cus"')]);
  });

  const goTo = (hash: string) => {
    act(() => {
      window.location.hash = hash;
      window.dispatchEvent(new Event('hashchange'));
    });
  };
  type Next = 'the library' | 'another model' | 'the users';
  const ADDRESS = {
    'the library': '#/',
    'another model': '#/models/other',
    'the users': '#/admin/users',
  };
  /** The user goes to another screen, which is up after that. */
  async function goOn(to: Next) {
    server.use(
      http.get('*/api/models/other', () =>
        HttpResponse.json({ ...fixtures.model, id: 'other', name: 'Other model' }),
      ),
    );
    goTo(ADDRESS[to]);
    if (to === 'the library') {
      await screen.findByRole('heading', { name: 'Models' });
    }
    await settled();
  }
  const NEXT = (['the library', 'another model', 'the users'] as const).flatMap((to) =>
    (['touch', 'classic'] as const).map((shell) => ({ to, shell })),
  );
  /** Types a name of the model itself, in a field that a user who may only read keeps. */
  async function typedModelName(shell: 'touch' | 'classic') {
    let field: HTMLElement;
    if (shell === 'touch') {
      await showTouch();
      fireEvent.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Model Properties' }));
      const sheet = await screen.findByRole('dialog', { name: fixtures.model.name });
      field = await within(sheet).findByLabelText('Name');
    } else {
      window.location.hash = `#/models/${MODEL}`;
      switchShell('classic');
      renderWithProviders(<App />);
      field = await screen.findByLabelText('Name:');
    }
    type(field, 'Archi');
    return field;
  }

  it.each(NEXT)('tells of a text that went with its model, first $to ($shell)', async (each) => {
    const sent = operations();
    const field = await typedModelName(each.shell);
    mayOnlyRead();
    await waitFor(() => {
      expect(field.matches('[readonly], :disabled, fieldset[disabled] *')).toBe(true);
    });
    expect(notices()).toEqual([]);
    await goOn(each.to);
    const told = dropped('Name "Archi"');
    if (each.to === 'another model') {
      expect(notices()).toEqual([told]);
      // It is no text of the model that tells of it.
      losesAccess('other');
      expect(await screen.findByText('You no longer have access to Other model.')).toBeTruthy();
    } else {
      if (each.to === 'the users') {
        // Whose screen has no notices.
        expect(document.body.textContent).not.toContain(told);
        await goOn('the library');
      }
      expect(screen.getByText(told)).toBeTruthy();
      // Once.
      goTo(`#/models/${MODEL}`);
      await settled();
      expect(notices()).toEqual([]);
      await goOn('the library');
      expect(screen.queryByText(told)).toBeNull();
    }
    expect(notices()).toEqual([]);
    await expectSent(sent);
  });

  it.each(NEXT)(
    'tells nowhere of a refusal that comes after the model closed, as of any edit ($to, $shell)',
    async (each) => {
      await typedModelName(each.shell);
      const sent: Operation[] = [];
      const answer = gate();
      server.use(
        http.post('*/api/models/:modelId/operations', async ({ request }) => {
          sent.push(((await request.json()) as OperationRequest).operation);
          await answer.passed;
          return HttpResponse.json(OBJECT_GONE, { status: 404 });
        }),
      );
      await goOn(each.to);
      expect(sent).toMatchObject([{ type: 'rename', name: 'Archi' }]);
      answer.open();
      await settled();
      expect(notices()).toEqual([]);
      if (each.to === 'another model') {
        losesAccess('other');
        expect(await screen.findByText('You no longer have access to Other model.')).toBeTruthy();
      } else {
        await goOn('the library');
      }
      expect(document.body.textContent).not.toContain('"Archi"');
      await goOn('another model');
      expect(notices()).toEqual([]);
    },
  );

  const LOST = 'You no longer have access to Archisurance.';
  it.each([
    { shell: 'touch', text: 'Cus' },
    { shell: 'classic', text: 'Archi' },
  ])(
    'sends nothing when the user loses the access to the model, whose library tells so ($shell)',
    async (each) => {
      const sent = operations();
      if (each.shell === 'touch') {
        await typedName();
      } else {
        window.location.hash = `#/models/${MODEL}`;
        switchShell('classic');
        renderWithProviders(<App />);
        type(await screen.findByLabelText('Name:'), each.text);
      }
      losesAccess();
      expect(await screen.findByText(`${LOST} ${dropped(`Name "${each.text}"`)}`)).toBeTruthy();
      await expectSent(sent);
    },
  );

  const putAway = (text: string) => {
    const [notice] = screen.getAllByRole('alert').filter((each) => each.textContent.includes(text));
    fireEvent.click(within(notice ?? document.body).getByRole('button', { name: 'Dismiss' }));
  };
  type Shown = Awaited<ReturnType<typeof typedName>>;
  /** Types a name for Insurant, whose edits are refused, with a message for each that is entered. */
  async function typesAgain({ press, sheet }: Shown, name: string, enters = true) {
    press(INSURANT);
    operations(recorded.fixedFolderError);
    const field = await within(sheet()).findByLabelText('Name');
    type(field, name);
    if (enters) {
      fireEvent.keyDown(field, { key: 'Enter' });
      await settled();
      expect(notices().at(-1)).toContain('Rename was not done');
    }
  }
  it.each([
    { notice: 'still shows', then: () => undefined, tells: 'Name "Cus"' },
    {
      notice: 'was put away',
      then: () => {
        putAway('Name "Cus"');
      },
    },
    {
      notice: 'still shows after another was put away',
      then: async (shown: Shown) => {
        await typesAgain(shown, 'A');
        putAway('Rename was not done');
      },
      tells: 'Name "Cus"',
    },
    {
      notice: 'gave way to newer ones',
      then: async (shown: Shown) => {
        for (const name of ['A', 'B', 'C']) {
          await typesAgain(shown, name);
        }
      },
    },
    {
      notice: 'still shows as another text goes with the model',
      then: (shown: Shown) => typesAgain(shown, 'Hol', false),
      tells: 'Name "Cus", Name "Hol"',
    },
    {
      notice: 'was of an earlier visit to the model',
      then: async () => {
        await goOn('the library');
        expect(document.body.textContent).not.toContain('Cus');
        goTo(`#/models/${MODEL}`);
        await screen.findByRole('button', { name: 'More' });
      },
    },
  ])('the library of a lost model tells of a text whose notice $notice: $tells', async (each) => {
    const shown = await typedName();
    deleted({ figures: [CLIENT] });
    await screen.findByRole('button', { name: 'Dismiss' });
    await each.then(shown);
    losesAccess();
    const says = each.tells === undefined ? LOST : `${LOST} ${dropped(each.tells)}`;
    expect(await screen.findByText(says)).toBeTruthy();
  });

  describe('as a screen fails (#328)', () => {
    beforeEach(() => {
      // React and the boundary report the error; the test keeps the output clean.
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    /** Fails once the selection holds Insurant, or once it is told to. */
    function Breaks() {
      const { selection } = useWorkbench();
      const [broken, setBroken] = useState(false);
      if (broken || selection.some(({ id }) => id === insurantFigure.id)) {
        throw new Error('The screen broke');
      }
      return (
        <button
          type="button"
          onClick={() => {
            setBroken(true);
          }}
        >
          Break
        </button>
      );
    }

    it.each([
      { when: 'by itself', button: 'Break' },
      { when: 'as it shows what the user went to', button: 'Choose another' },
    ])('sends nothing when it fails $when, as its text says', async ({ button }) => {
      const sent = operations();
      renderWithProviders(
        <ErrorBoundary>
          <WorkbenchProvider access={OWNER} modelId={MODEL}>
            <Choose name="Choose" selection={[clientFigure]} />
            <Choose name="Choose another" selection={[insurantFigure]} />
            <PropertiesPanel />
            <Notices />
            <Breaks />
          </WorkbenchProvider>
        </ErrorBoundary>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
      const field = await screen.findByLabelText('Name:');
      type(field, 'Cus');
      fireEvent.click(screen.getByRole('button', { name: button }));
      expect(field.isConnected).toBe(false);
      expect(screen.getByRole('alert').textContent).toContain(
        'A text that you were still typing is lost',
      );
      expect(document.body.textContent).not.toContain(dropped('Name "Cus"'));
      // Nor does the screen that comes next tell of it again.
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByRole('button', { name: 'Break' });
      expect(notices()).toEqual([]);
      await expectSent(sent);
    });
  });

  it.each([
    { column: 'name', holds: 'Owner', text: 'Payer' },
    { column: 'value', holds: 'Sales', text: 'Marketing' },
  ])('ends a property $column of the classic shell with its row', async (each) => {
    const label = `Property ${each.column}`;
    const sent = operations();
    const rows = { value: [{ key: 'Owner', value: 'Sales' }] };
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () =>
        HttpResponse.json({ ...client, properties: rows.value }),
      ),
    );
    const press = await showClassic('Properties');
    const edited = async () => {
      fireEvent.doubleClick(await screen.findByRole('cell', { name: each.holds }));
      const cell = await screen.findByLabelText(label);
      type(cell, each.text);
      return cell;
    };
    fireEvent.keyDown(await edited(), { key: 'Escape' });
    expect(notices()).toEqual([]);
    const field = await edited();
    rows.value = [];
    changedElsewhere('removeProperty');
    await gone(field);
    // Nor does the cell come back with a row there.
    rows.value = [{ key: 'Owner', value: 'Sales' }];
    changedElsewhere('addProperty');
    await screen.findByRole('cell', { name: each.holds });
    expect(screen.queryByLabelText(label)).toBeNull();
    // Nothing is lost with a text that was typed back.
    const same = await edited();
    type(same, each.holds);
    rows.value = [];
    changedElsewhere('removeProperty');
    await gone(same);
    press('Choose another');
    await expectSent(sent);
    expect(notices()).toEqual([dropped(`${label} "${each.text}"`)]);
  });

  it('tells of a property row of the touch shell that someone else deleted', async () => {
    const sent = operations();
    const { press, openSheet } = await showTouch();
    press(CLIENT);
    const sheet = within(await openSheet('Details'));
    type(await sheet.findByLabelText('Name of property 1'), 'Payer');
    type(sheet.getByLabelText('Value of Owner'), 'Marketing');
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () => HttpResponse.json(client)),
    );
    changedElsewhere('removeProperty');
    await waitFor(() => {
      expect(notices()).toEqual([
        dropped('Name of property 1 "Payer", Value of Owner "Marketing"'),
      ]);
    });
    await expectSent(sent);
  });

  it('names a default colour of the model by its own label, in both shells', async () => {
    const sent = operations();
    const colour = await lineColourOfModel();
    type(colour, '#123456');
    mayOnlyRead();
    await waitFor(() => {
      expect(colour).toHaveProperty('disabled', true);
    });
    const sheet = within(screen.getByRole('dialog', { name: fixtures.model.name }));
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }));
    const told = [dropped('Element line colour "#123456"')];
    await waitFor(() => {
      expect(notices()).toEqual(told);
    });
    cleanup();

    const press = await showClassic('Colours', [
      { id: MODEL, kind: 'model', type: 'ArchimateModel', label: fixtures.model.name },
    ]);
    fireEvent.click(await screen.findByRole('option', { name: 'Element line colour' }));
    type(screen.getByLabelText(/^Choose the colour of/), '#123456');
    press('Keep what is left');
    expect(notices()).toEqual(told);
    await expectSent(sent);
  });
});

describe('what the app does by itself while something is typed in the touch shell (#571)', () => {
  const HALF = 'Half a na';
  /** Answers a read of the view by any ID. */
  function viewsByAnyId() {
    const read = fixtures.views[LAYERED];
    server.use(
      http.get(`*/api/models/${MODEL}/views/:viewId`, ({ params }) =>
        HttpResponse.json({ ...read, view: { ...read?.view, id: params.viewId } }),
      ),
    );
  }
  /** As a browser does and the test DOM does not: a move tells `popstate` at once, and then `hashchange`. */
  function popstateFirst() {
    for (const way of ['assign', 'replace'] as const) {
      const go = window.location[way].bind(window.location);
      vi.spyOn(window.location, way).mockImplementation((address) => {
        go(address);
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      });
    }
  }
  /** Back, past the entry that the layers have. */
  const back = () => {
    window.history.replaceState(null, '');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
  };
  /** Types half a name in the sheet of the model, over the view. */
  async function typedForModel() {
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Model Properties' }));
    const sheet = await screen.findByRole('dialog', { name: fixtures.model.name });
    const field = await within(sheet).findByLabelText<HTMLInputElement>('Name');
    field.focus();
    type(field, HALF);
    // The typing takes its entry of back in the history in a later task.
    await act(() => Promise.resolve());
    return {
      field,
      close: () => {
        fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
      },
    };
  }
  /** The sheet of the view itself, from the picker of the views. */
  async function sheetOfView() {
    fireEvent.click(screen.getByRole('button', { name: /Layered View/ }));
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    const [recent] = await within(picker).findAllByRole('button', {
      name: 'Details of Layered View',
    });
    fireEvent.click(recent ?? picker);
    return screen.findByRole('dialog', { name: 'Layered View' });
  }
  const goesOn = (field: HTMLInputElement) => {
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe(HALF);
  };
  const at = (hash: string) =>
    waitFor(() => {
      expect(window.location.hash).toBe(hash);
    });

  it('the typing in a sheet goes on when the view behind it is gone, and back gives it up', async () => {
    popstateFirst();
    const sent = operations();
    await showTouch();
    const { field, close } = await typedForModel();
    server.use(
      http.get(`*/api/models/${MODEL}/views/${LAYERED}`, () =>
        HttpResponse.json({ message: 'No view', code: 'ViewNotFound' }, { status: 404 }),
      ),
    );
    changedElsewhere('delete');
    await at(`#/models/${MODEL}`);
    await settled();
    goesOn(field);
    expect(screen.queryByRole('dialog', { name: 'Views' })).toBeNull();
    // Back is the user's again, also after a move to where the page is already.
    const backGivesUp = () => {
      back();
      expect(field.isConnected).toBe(true);
      expect(field.value).toBe(fixtures.model.name);
    };
    backGivesUp();
    type(field, HALF);
    await act(() => Promise.resolve());
    navigate({ screen: 'workbench', modelId: MODEL }, true);
    backGivesUp();
    await expectSent(sent);
    expect(notices()).toEqual(['The view no longer exists.']);
    // The picker of the views waited for the sheet, whose field it would take the focus from.
    close();
    expect(await screen.findByRole('dialog', { name: 'Views' })).toBeTruthy();
  });

  it('the typing in a sheet goes on when what is selected in the view behind it is gone (#623)', async () => {
    const sent = operations();
    const { press } = await showTouch();
    press(CLIENT);
    await screen.findByRole('toolbar', { name: 'Actions of Client' });
    const { field } = await typedForModel();
    deleted({ figures: [CLIENT] });
    await waitFor(() => {
      expect(screen.queryByRole('toolbar', { name: 'Actions of Client', hidden: true })).toBeNull();
    });
    await settled();
    goesOn(field);
    await expectSent(sent);
    expect(notices()).toEqual([]);
  });

  it('the typing in a sheet goes on when the view behind it gets its new ID, and applies once', async () => {
    popstateFirst();
    viewsByAnyId();
    const sent = operations();
    const newId = answerNewId();
    await showTouch(
      <>
        <App />
        <Repair kind="view" id={LAYERED} />
      </>,
    );
    const { field, close } = await typedForModel();
    giveNewId();
    await waitFor(() => {
      expect(newId.id()).not.toBe('');
    });
    await at(`#/models/${MODEL}/views/${newId.id()}`);
    await settled();
    goesOn(field);
    expect(sent).toEqual([]);
    close();
    await expectSent(sent, { type: 'rename', name: HALF, target: { kind: 'model' } });
  });

  /** Holds each new object until its gate opens, in the order asked for, and tells what was sent. */
  function creations() {
    const sent: { readonly operation: Operation; readonly stored: ReturnType<typeof gate> }[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        const stored = gate();
        sent.push({ operation, stored });
        await stored.passed;
        const id = 'id' in operation ? operation.id : '';
        const kind = operation.type === 'createElement' ? 'concept' : 'view';
        const versions = [{ target: { kind, id }, version: 'v-new' }];
        return HttpResponse.json({ ...recorded.renameResult, versions, inverse: operation });
      }),
    );
    return sent;
  }
  /** Asks for a new view in the picker of the views, and closes that. */
  async function newView() {
    fireEvent.click(screen.getByRole('button', { name: /Layered View/ }));
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const dialog = await screen.findByRole('dialog', { name: 'New View' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    fireEvent.click(within(picker).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  }
  /** Asks for a new element in the picker of `New Element`, whose sheet opens once it is stored. */
  async function newElement() {
    fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
    const picker = await screen.findByRole('dialog', { name: 'New Element' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Business Actor' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  }

  /** Opens a sheet for the next new view, with its name and a choice that takes no typing. */
  async function nextView() {
    fireEvent.click(screen.getByRole('button', { name: /Layered View/ }));
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'New View' }));
    const sheet = within(await screen.findByRole('dialog', { name: 'New View' }));
    return {
      name: sheet.getByRole('textbox', { name: 'Name' }),
      choice: sheet.getByRole('button', { name: /Sketch/ }),
    };
  }
  /** Opens the sheet for a new element, with the same. */
  async function nextElement() {
    fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
    const picker = within(await screen.findByRole('dialog', { name: 'New Element' }));
    return {
      name: picker.getByRole('searchbox'),
      choice: picker.getByRole('button', { name: /Layer/ }),
    };
  }

  /** Asks for a view generated for Client. */
  async function generatedView(press: Awaited<ReturnType<typeof showTouch>>['press']) {
    press(CLIENT);
    const canvas = document.querySelector(`[data-view="${LAYERED}"]`) ?? document.body;
    fireEvent.keyDown(canvas, { key: 'g', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Generate View' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  }

  it.each([
    { what: 'view', ask: newView },
    { what: 'element', ask: newElement },
    { what: 'generated view', ask: generatedView },
  ])(
    'the typing goes on in a sheet that the user went to since they asked for a new $what (#602)',
    async ({ ask }) => {
      popstateFirst();
      viewsByAnyId();
      const sent = creations();
      const { press } = await showTouch();
      await ask(press);
      const { field } = await typedForModel();
      sent[0]?.stored.open();
      await settled();
      goesOn(field);
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(sent).toHaveLength(1);
      expect(notices()).toEqual([]);
    },
  );

  it.each([
    { what: 'view', ask: newView, sheet: 'New View' },
    { what: 'generated view', ask: generatedView, sheet: 'New View' },
    { what: 'view', ask: newView, sheet: 'New Element' },
  ])(
    'a new $what does not close the sheet $sheet that they opened since, with the name typed in it (#602)',
    async ({ ask, sheet }) => {
      popstateFirst();
      viewsByAnyId();
      const sent = creations();
      const { press } = await showTouch();
      await ask(press);
      const next = sheet === 'New View' ? await nextView() : await nextElement();
      fireEvent.change(next.name, { target: { value: HALF } });
      // The focus has left the field for a choice of the sheet.
      next.choice.focus();
      sent[0]?.stored.open();
      await settled();
      expect(next.name.isConnected).toBe(true);
      expect(next.name).toHaveProperty('value', HALF);
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    },
  );

  it('a new view does not open once the user went to another one (#602)', async () => {
    const sent = creations();
    await showTouch();
    await newView();
    openOtherView();
    sent[0]?.stored.open();
    await settled();
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${OTHER_VIEW}`);
  });

  it.each([
    { first: 'a new view', then: 'a new view', ask: newView, next: newView },
    { first: 'a generated view', then: 'a new view', ask: generatedView, next: newView },
    { first: 'a generated view', then: 'a new element', ask: generatedView, next: newElement },
  ])(
    'of $first and $then asked for one after the other, the last one shows (#602)',
    async ({ ask, next }) => {
      popstateFirst();
      viewsByAnyId();
      const sent = creations();
      const { press } = await showTouch();
      await ask(press);
      await next();
      const opened = async (index: number) => {
        const created = sent[index];
        created?.stored.open();
        const operation = created?.operation;
        if (operation?.type === 'createElement') {
          await screen.findByRole('dialog', { name: 'Business Actor' });
        } else {
          const id = operation !== undefined && 'id' in operation ? operation.id : undefined;
          await at(`#/models/${MODEL}/views/${String(id)}`);
        }
        await settled();
      };
      await opened(0);
      await opened(1);
    },
  );

  it('a view generated from the sheet of an element opens once that sheet is closed, and a new view after it (#602)', async () => {
    popstateFirst();
    viewsByAnyId();
    const sent = creations();
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json(fixtures.searches['types=BusinessActor']),
      ),
    );
    await showTouch();
    fireEvent.click(screen.getByRole('button', { name: 'Search the Model' }));
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'Client' } });
    const matches = await screen.findByRole('list', { name: 'Matches' }, { timeout: 5000 });
    fireEvent.click(within(matches).getByRole('button', { name: /^Client/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Client' });
    fireEvent.click(await within(sheet).findByRole('button', { name: /^Generate View/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Generate View' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The sheet, and then the search that it was opened from.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }),
    );
    await newView();
    for (const index of [0, 1]) {
      const created = sent[index];
      created?.stored.open();
      const operation = created?.operation;
      const id = operation !== undefined && 'id' in operation ? operation.id : undefined;
      await at(`#/models/${MODEL}/views/${String(id)}`);
      await settled();
    }
  });

  it('what is typed for two figures goes on when one of them gets its new ID', async () => {
    const sent = operations();
    const newId = answerNewId();
    const { press, openSheet, sheet } = await showTouch(
      <>
        <App />
        <Repair kind="component" id={INSURANT} />
      </>,
    );
    press(CLIENT);
    await openSheet('Style');
    press(INSURANT, { ctrlKey: true });
    await within(sheet()).findByRole('heading', { name: '2 selected objects' });
    const field = await within(sheet()).findByLabelText<HTMLInputElement>('Fill Opacity');
    field.focus();
    type(field, '1');
    giveNewId();
    await waitFor(() => {
      expect(newId.id()).not.toBe('');
    });
    await settled();
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('1');
    expect(sent).toEqual([]);
  });

  /** Types half a name in the sheet of the view itself, after `ask` asked something of it there. */
  async function typedForView(ask: (sheet: HTMLElement) => void | Promise<void>) {
    const sheet = await sheetOfView();
    const field = await within(sheet).findByLabelText('Name');
    await ask(sheet);
    field.focus();
    type(field, HALF);
    await act(() => Promise.resolve());
    return field;
  }
  const chosen = (button: string) => (sheet: HTMLElement) => {
    fireEvent.click(within(sheet).getByRole('button', { name: button }));
  };

  it.each([
    {
      how: 'stays as its object was duplicated before that (#602)',
      make: () => typedForView(chosen('Duplicate')),
      stays: true,
    },
    { how: 'follows the new ID of its object', make: () => typedForView(giveNewId) },
    {
      how: 'closes as the user deleted its object',
      make: () =>
        typedForView(async (sheet) => {
          chosen('Delete from Model')(sheet);
          chosen('Yes')(await screen.findByRole('dialog', { name: 'Delete' }));
        }),
    },
  ])('nothing is sent when a sheet that is typed in $how', async ({ make, stays = false }) => {
    popstateFirst();
    viewsByAnyId();
    const sent: Operation[] = [];
    const stored = gate();
    const view = { id: LAYERED, type: 'ArchimateDiagramModel', label: 'Layered View' };
    const impact = { concepts: [], views: [view], folders: [], components: [] };
    server.use(
      http.get('*/api/models/:modelId/versions', () =>
        HttpResponse.json({ items: [{ target: { kind: 'view', id: LAYERED }, version: 'v' }] }),
      ),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation, dryRun = false } = (await request.json()) as OperationRequest;
        if (!dryRun) {
          sent.push(operation);
          await stored.passed;
        }
        const id = operation.type === 'createElement' ? operation.id : 'another';
        const versions = [{ target: { kind: 'concept', id }, version: 'v-new' }];
        const result = { ...recorded.renameResult, dryRun, versions, impact };
        return HttpResponse.json({ ...result, inverse: operation });
      }),
    );
    await showTouch(
      <>
        <App />
        <Repair kind="view" id={LAYERED} />
      </>,
    );
    const field = await make();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    stored.open();
    await waitFor(() => {
      expect(field.isConnected).toBe(stays);
    });
    await settled();
    expect(field.isConnected).toBe(stays);
    expect(sent.map(({ type }) => type)).not.toContain('rename');
    expect(sent).toHaveLength(1);
    expect(notices()).toEqual(stays ? [] : [dropped(`Name "${HALF}"`)]);
  });

  // A new object that the user selected another one after is in `touchConnectDropped.test.tsx`.
  it.each([
    { tab: 'Details', name: 'Name', text: HALF },
    { tab: 'Style', name: 'Fill Opacity', text: '1' },
  ] as const)(
    'what is typed in $name goes on when a new object shows that was asked for before (#602)',
    async ({ tab, name, text }) => {
      const sent = operations();
      const { press, openSheet, sheet } = await showTouch();
      const read = fixtures.views[LAYERED];
      const shown = gate();
      server.use(
        http.get(`*/api/models/${MODEL}/views/${LAYERED}`, async () => {
          await shown.passed;
          const added = sent.flatMap((each) =>
            each.type === 'addComponents' ? each.components.map(({ object }) => object) : [],
          );
          const children = [...((read?.view.children ?? []) as object[]), ...added];
          return HttpResponse.json({ ...read, view: { ...read?.view, children } });
        }),
      );
      press(CLIENT);
      const canvas = document.querySelector(`[data-view="${LAYERED}"] > div > svg`);
      fireEvent.contextMenu(canvas ?? document.body, { clientX: 1, clientY: 1 });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Add…' }));
      const picker = await screen.findByRole('dialog', { name: 'Add to View' });
      fireEvent.click(await within(picker).findByRole('button', { name: 'Note' }));
      await waitFor(() => {
        expect(sent).toMatchObject([{ type: 'addComponents' }]);
      });
      const field = await within(await openSheet(tab)).findByLabelText(name);
      field.focus();
      type(field, text);
      shown.open();
      await settled();
      expect(field.isConnected).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(within(sheet()).queryByDisplayValue(text)).toBe(field);
      expect(notices()).toEqual([]);
      await expectSent(sent, { type: 'addComponents' });
    },
  );
});

describe('a field that goes as the session ends or changes (#571)', () => {
  const USER = 'webarchi.session.user';
  const other = { ...session, user: { ...session.user, id: 'other', displayName: 'Another user' } };
  /** Whose the browser's session is, as the app-api answers it: another user's, or nobody's. */
  const sessionIs = (now: typeof session | undefined) => {
    server.use(
      http.get('*/api/session', () =>
        now === undefined
          ? HttpResponse.json(
              { statusCode: 401, message: 'Sign in first', code: 'Unauthenticated' },
              { status: 401 },
            )
          : HttpResponse.json(now),
      ),
    );
  };
  /** Another tab of the browser names whose the browser is from here on. */
  const toldElsewhere = (userId: string | undefined) => {
    act(() => {
      if (userId === undefined) {
        window.localStorage.removeItem(USER);
      } else {
        window.localStorage.setItem(USER, userId);
      }
      window.dispatchEvent(new StorageEvent('storage', { key: USER }));
    });
  };

  /** A name and an open picker's colour, typed and chosen within the gate, in each its own shell. */
  async function typedWithin() {
    const calls: string[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        calls.push(operation.type);
        return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
      }),
      http.delete('*/api/session', () => {
        calls.push('sign-out');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const shown = await showTouch(
      <SessionGate>
        <App />
      </SessionGate>,
    );
    shown.press(CLIENT);
    const field = await within(await shown.openSheet('Details')).findByLabelText('Name');
    field.focus();
    type(field, 'Cus');
    return { ...shown, calls, field };
  }

  it.each([
    {
      what: 'nobody’s, as another tab tells',
      now: undefined,
      tell: () => {
        toldElsewhere(undefined);
      },
    },
    {
      what: 'another user’s, as another tab tells',
      now: other,
      tell: () => {
        toldElsewhere('other');
      },
    },
    {
      what: 'another user’s, as the page reads by itself',
      now: other,
      tell: () => {
        act(() => {
          focusManager.setFocused(false);
          focusManager.setFocused(true);
        });
      },
    },
  ])('sends nothing when the session is $what', async ({ now, tell }) => {
    const { calls, field } = await typedWithin();
    sessionIs(now);
    tell();
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await settled();
    expect(calls).toEqual([]);
    expect(document.body.textContent).not.toContain('Cus"');
    expect(takeDropped(MODEL)).toEqual([]);
    if (now !== undefined) {
      // Nor does the library of the next user tell of it.
      await screen.findByRole('button', { name: 'More' });
      losesAccess();
      expect(await screen.findByText('You no longer have access to Archisurance.')).toBeTruthy();
    }
  });

  it.each([
    {
      ends: 'by itself',
      end: (queries: QueryClient) => {
        endSession(queries, true);
      },
    },
    // Whose screens go before the session is over.
    { ends: 'as the user signs out', end: signOut },
  ])('what was dropped before is forgotten with a session that ends $ends', async ({ end }) => {
    const { queries } = await typedWithin();
    deleted({ figures: [CLIENT] });
    await waitFor(() => {
      expect(notices()).toEqual([dropped('Name "Cus"')]);
    });
    act(() => {
      end(queries);
    });
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(takeDropped(MODEL)).toEqual([]);
  });

  /** The classic panel within the gate, until its model is closed. */
  function Screens() {
    const [closed, setClosed] = useState(false);
    const close = () => {
      setClosed(true);
    };
    return closed ? null : (
      <WorkbenchProvider access={OWNER} modelId={MODEL}>
        <Choose name="Choose" selection={[clientFigure, insurantFigure]} />
        <Choose name="Choose one" selection={[clientFigure]} />
        <Choose name="Choose nothing" selection={[]} />
        <PropertiesPanel />
        <button type="button" onClick={close}>
          Close the model
        </button>
      </WorkbenchProvider>
    );
  }
  const press = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name }));
  };
  const COMES = {
    'the session ended by itself': async (queries: QueryClient) => {
      act(() => {
        endSession(queries, true);
      });
      await screen.findByRole('heading', { name: 'Sign in' });
    },
    'the user signs out': async (queries: QueryClient) => {
      act(() => {
        signOut(queries);
      });
      await screen.findByText(/A change of yours is still being stored/);
    },
    'the session is another user’s': async () => {
      sessionIs(other);
      toldElsewhere('other');
      await screen.findByRole('button', { name: 'Choose' });
    },
    'its model is closed in the same session': () => press('Close the model'),
  };

  it.each([
    { waits: 'what it reads first', now: 'the session ended by itself', sends: false },
    { waits: 'what it reads first', now: 'the user signs out', sends: true },
    { waits: 'what it reads first', now: 'the session is another user’s', sends: false },
    { waits: 'what it reads first', now: 'its model is closed in the same session', sends: true },
    { waits: 'its turn', now: 'the session is another user’s', sends: false },
    { waits: 'its turn', now: 'the user signs out', sends: true },
    { waits: 'its turn', now: 'its model is closed in the same session', sends: true },
  ] as const)('an edit waits for $waits while $now (sent: $sends)', async (each) => {
    const sent: string[] = [];
    const held = gate();
    server.use(
      http.get('*/api/models/:modelId/versions', async () => {
        await held.passed;
        const target = { kind: 'concept', id: insurantFigure.id };
        return HttpResponse.json({ items: [{ target, version: 'v-now' }], missing: [] });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as OperationRequest;
        sent.push(operation.type);
        await held.passed;
        return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
      }),
      http.delete('*/api/session', () => {
        sent.push('sign-out');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { client: queries } = renderWithProviders(
      <SessionGate>
        <Screens />
      </SessionGate>,
    );
    const reads = each.waits === 'what it reads first';
    await press(reads ? 'Choose' : 'Choose one');
    const name = await screen.findByLabelText('Name:');
    type(name, 'Customer');
    if (!reads) {
      fireEvent.keyDown(name, { key: 'Enter' });
      type(screen.getByLabelText('Documentation:'), 'Who buys.');
    }
    await press('Choose nothing');
    await settled();
    const before = reads ? [] : ['rename'];
    expect(sent).toEqual(before);
    await COMES[each.now](queries);
    held.open();
    const after = [
      ...before,
      ...(each.sends ? [reads ? 'compound' : 'setDocumentation'] : []),
      // The end of the session comes after the edit (#612).
      ...(each.now === 'the user signs out' ? ['sign-out'] : []),
    ];
    await waitFor(() => {
      expect(sent).toEqual(after);
    });
    await settled();
    expect(sent).toEqual(after);
  });

  it.each([
    { what: 'here', leave: signOut },
    { what: 'everywhere', leave: signOutEverywhere },
  ])('applies what the field holds first when the user signs out $what', async ({ leave }) => {
    const { calls, field, queries } = await typedWithin();
    server.use(
      http.post('*/api/session/end-all', () => {
        calls.push('sign-out');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    act(() => {
      leave(queries);
    });
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(field.isConnected).toBe(false);
    await settled();
    expect(calls).toEqual(['rename', 'sign-out']);
  });
});
