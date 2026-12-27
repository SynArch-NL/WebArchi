// @vitest-environment happy-dom

// What was typed or chosen in a field and is not applied yet when the field goes (#571), in both
// shells: it applies once, to what it was typed for (`model/leaving.ts`). A press on another object
// changes the selection before the field loses the focus, so no test here lets the field be left
// first, as `fireEvent.blur` would: the touch shell gets the press on the figure itself, and the
// classic panel the selection that such a press makes. The order of a real browser is held by the
// GUI flows of `touch-shell-style.spec.ts` and `formatting.spec.ts`.

import { focusManager, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { conceptQuery } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { EditingProvider, useEditingActions } from '../src/editing/EditingContext.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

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
  cleanup();
  // What a field that went with the test sent is answered before the next test begins.
  await readsSettled();
  focusManager.setFocused(undefined);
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
async function showTouch() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  const { client: queries } = renderWithProviders(<App />);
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

function Choose({ name, selection }: { name: string; selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection);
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

/** The classic panel at a tab of the first selection, with a button that makes the other one. */
async function showClassic(
  tab: string,
  first: readonly Selected[] = [clientFigure],
  other: readonly Selected[] = [insurantFigure],
) {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      <Choose name="Choose" selection={first} />
      <Choose name="Choose another" selection={other} />
      <Choose name="Choose nothing" selection={[]} />
      <PropertiesPanel />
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
    touch: { tab: 'Details', field: 'Name' },
    classic: { tab: 'Main', field: 'Name:' },
    operation: { type: 'rename', name: 'Customer', ...onClient },
  },
  {
    name: 'a text of several lines',
    text: 'Who buys.\nAnd pays.',
    touch: { tab: 'Details', field: 'Documentation' },
    classic: { tab: 'Main', field: 'Documentation:' },
    operation: { type: 'setDocumentation', documentation: 'Who buys.\nAnd pays.', ...onClient },
  },
  {
    name: 'a property value',
    text: 'Marketing',
    touch: { tab: 'Details', field: 'Value of Owner' },
    classic: { tab: 'Properties', field: 'Property value' },
    operation: { type: 'setProperty', index: 0, value: 'Marketing', ...onClient },
  },
  {
    name: 'a number',
    text: '100',
    touch: { tab: 'Style', field: 'Fill Opacity' },
    classic: { tab: 'Appearance', field: 'Fill Opacity' },
    operation: { type: 'setFormat', formats: { alpha: 100 }, ...onFigure },
  },
  {
    name: 'a colour of an open picker',
    text: '#123456',
    touch: { tab: 'Style', field: 'Fill Colour' },
    classic: { tab: 'Appearance', field: 'Choose Fill Colour' },
    operation: { type: 'setFormat', formats: { fillColor: '#123456' }, ...onFigure },
  },
  {
    name: 'a label expression',
    text: '${type}',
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
    // What a browser tells of a new address: `popstate` first, as for back, which happy-dom leaves
    // out, and then `hashchange`.
    window.history.replaceState(null, '', `#/models/${MODEL}/views/${OTHER_VIEW}`);
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    act(() => {
      window.dispatchEvent(new Event('hashchange'));
    });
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
      fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
      expect(field.value).toBe(text);
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(field.value).toBe(stored);
      press(INSURANT);
      await expectSent(sent);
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

  it('Enter is a new line in a text of several lines, and applies it with Ctrl', async () => {
    const sent = operations();
    const { field } = await fieldOfClient('Details', 'Documentation');
    type(field, 'Who buys.');
    fireEvent.keyDown(field, { key: 'Enter' });
    await expectSent(sent);
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await expectSent(sent, { type: 'setDocumentation', documentation: 'Who buys.', ...onClient });
  });

  it('a text that a refusal gave back stays in its field, and is not sent again', async () => {
    const sent = operations(recorded.fixedFolderError);
    const { press, field } = await fieldOfClient('Details', 'Name');
    type(field, 'Customer');
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findByRole('alert');
    expect(field.value).toBe('Customer');
    // Escape gives up a typing only.
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(field.value).toBe('Customer');
    press(INSURANT);
    await expectSent(sent, { type: 'rename', name: 'Customer' });
  });

  it('a label expression that a refusal gave back is not sent again in the classic shell either', async () => {
    const sent = operations(recorded.fixedFolderError);
    const press = await showClassic('Label');
    const field = await screen.findByLabelText<HTMLTextAreaElement>('Label Expression');
    type(field, '${type}');
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await settled();
    expect(field.value).toBe('${type}');
    fireEvent.blur(field);
    press('Choose another');
    await expectSent(sent, { type: 'setLabelExpression' });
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

  it('a user who may only read now changes nothing, and is told so', async () => {
    const sent = operations();
    const { field } = await fieldOfClient('Details', 'Name');
    type(field, 'Customer');
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
      ),
    );
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('access', {});
    });
    expect((await screen.findByRole('alert')).textContent).toContain(
      'You may read this model, not change it.',
    );
    expect(field.isConnected).toBe(false);
    await expectSent(sent);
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

  it.each([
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
  ])(
    'applies $name to them, and not to one that is selected as well since',
    async ({ name, text, operation }) => {
      const sent = operations();
      const { press, openSheet, sheet } = await showTouch();
      press(CLIENT);
      await openSheet('Style');
      press(INSURANT, { ctrlKey: true });
      await within(sheet()).findByRole('heading', { name: '2 selected objects' });
      type(await within(sheet()).findByLabelText(name), text);
      press(REGISTRATION, { ctrlKey: true });
      await within(sheet()).findByRole('heading', { name: '3 selected objects' });
      expect(within(sheet()).getByLabelText(name)).not.toHaveProperty('value', text);
      await expectSent(sent, both(operation));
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

  it('applies a name to the concepts that it was typed for, also when as many others follow', async () => {
    const sent = operations();
    const other = fixtures.concepts['521'];
    server.use(
      http.get('*/api/models/:modelId/versions', ({ request }) =>
        HttpResponse.json({
          items: new URL(request.url).searchParams
            .getAll('ids')
            .map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        }),
      ),
    );
    const press = await showClassic(
      'Main',
      [clientFigure, figureOf('521', other?.label ?? '', REGISTRATION)],
      [clientFigure, insurantFigure],
    );
    type(await screen.findByLabelText('Name:'), 'Customer');
    press('Choose another');
    await expectSent(sent, {
      type: 'compound',
      operations: [
        { type: 'rename', target: { id: client.id }, name: 'Customer' },
        { type: 'rename', target: { id: '521' }, name: 'Customer' },
      ],
    });
  });
});

describe('what is typed for an object that is deleted meanwhile (#571)', () => {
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
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('change', {
        lastChange: {
          by: 'https://example.org/user/other',
          at: '2026-12-13T10:00:00.000Z',
          operation: 'delete',
        },
        operations: ['delete'],
      });
    });
  }

  it.each([
    { read: 'its own read', gone: { concept: true } },
    { read: 'its own read and that of its view', gone: { concept: true, figures: [CLIENT] } },
  ])('sends nothing and says nothing once $read did not find it', async ({ gone }) => {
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
    expect(screen.queryByRole('alert')?.textContent ?? '').not.toContain('Rename');
  });

  it('sends nothing once the read of its relations did not find it, before its own answers', async () => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet } = await showTouch();
    press(CLIENT);
    const field = await within(await openSheet('Details')).findByLabelText('Name');
    type(field, 'Customer');
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, async () => {
        await waitFor(() => {
          expect(field.isConnected).toBe(false);
        });
        return HttpResponse.json(CONCEPT_GONE, { status: 404 });
      }),
      http.get(`*/api/models/${MODEL}/concepts/${client.id}/relations`, () =>
        HttpResponse.json(CONCEPT_GONE, { status: 404 }),
      ),
    );
    deleted({});
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await expectSent(sent);
  });

  it('sends nothing while the read that did not find it is tried again', async () => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet, sheet, queries } = await showTouch();
    // As the app does (`main.tsx`): a failed read is tried once more, after a while.
    queries.setDefaultOptions({ queries: { retry: 1, retryDelay: 60_000 } });
    press(CLIENT);
    type(await within(await openSheet('Details')).findByLabelText('Name'), 'Customer');
    const concept = conceptQuery(MODEL, client.id).queryKey;
    const view = gate();
    deleted({ concept: true, figures: [CLIENT], after: view.passed });
    await waitFor(() => {
      expect(queries.getQueryState(concept)?.fetchFailureReason).toBeTruthy();
    });
    expect(queries.getQueryState(concept)?.error).toBeNull();
    view.open();
    await within(sheet()).findByRole('heading', { name: 'Layered View' });
    await act(() => Promise.resolve());
    expect(sent).toEqual([]);
  });

  it('sends nothing for a figure that left the view, and the edit of the others for several', async () => {
    const sent = operations();
    const { press, openSheet, sheet } = await showTouch();
    press(CLIENT);
    type(await within(await openSheet('Style')).findByLabelText('Fill Opacity'), '100');
    deleted({ figures: [CLIENT] });
    await within(sheet()).findByRole('heading', { name: 'Layered View' });
    await expectSent(sent);

    press(INSURANT);
    press(REGISTRATION, { ctrlKey: true });
    await within(sheet()).findByRole('heading', { name: '2 selected objects' });
    type(await within(sheet()).findByLabelText('Fill Opacity'), '50');
    deleted({ figures: [CLIENT, REGISTRATION] });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await expectSent(sent, {
      type: 'compound',
      operations: [{ target: { kind: 'component', id: INSURANT }, formats: { alpha: 50 } }],
    });
    expect((sent[0] as { operations: unknown[] }).operations).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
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

  it('sends every other edit, also of an object that a read did not find, as one that Undo brought back', async () => {
    const sent = operations();
    server.use(
      http.get(`*/api/models/${MODEL}/concepts/${client.id}`, () =>
        HttpResponse.json(CONCEPT_GONE, { status: 404 }),
      ),
    );
    const rename = { type: 'rename', ...onClient, name: 'Customer' } as Operation;
    function Edits() {
      const { run, leaving } = useEditingActions();
      const { isError } = useQuery(conceptQuery(MODEL, client.id));
      const edit = () => void run('Rename', rename);
      return isError ? (
        <>
          <button type="button" onClick={edit}>
            Edit
          </button>
          <button
            type="button"
            onClick={() => {
              leaving(edit);
            }}
          >
            Leave
          </button>
        </>
      ) : null;
    }
    renderWithProviders(
      <EditingProvider modelId={MODEL} canEdit>
        <Edits />
      </EditingProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    await expectSent(sent);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await expectSent(sent, rename);
  });

  it('says nothing when only the app-api finds that it is gone, and tells of any other refusal', async () => {
    const sent = operations(OBJECT_GONE);
    const { press, openSheet, sheet } = await showTouch();
    press(CLIENT);
    type(await within(await openSheet('Details')).findByLabelText('Name'), 'Customer');
    press(INSURANT);
    await expectSent(sent, { type: 'rename', name: 'Customer', ...onClient });
    expect(screen.queryByRole('alert')).toBeNull();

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
