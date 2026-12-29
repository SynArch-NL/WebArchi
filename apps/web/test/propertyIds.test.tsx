// @vitest-environment happy-dom

// What a user has under hand in a list of properties stays with its property while the list changes under
// it (#623), in both shells: the cell that is typed in, the rows that are selected, and an open menu. The
// app-api of this test keeps the properties as they are stored, and refuses an edit that expects another
// version, as the real one does, so that what is stored in the end shows that no edit reached another
// property. The rule itself is `placesBefore`, whose cases stand first.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { conceptQuery } from '../src/api/queries.ts';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { Notices } from '../src/editing/EditingControls.tsx';
import { placesBefore } from '../src/model/propertyIds.ts';
import { PropertyList } from '../src/touch/PropertyList.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate, type Gate } from './gate.ts';
import { nextTask } from './layeredView.tsx';
import { dropped, notices } from './notices.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MODEL = fixtures.MODEL_ID;
const [CLIENT, CUSTOMER] = ['1337', '521'] as const;
const CONFLICT = /someone else|changed since|read again/;

interface Property {
  readonly key: string;
  readonly value: string;
}
/** Properties as `Name=value`. */
const list = (...properties: readonly string[]): Property[] =>
  properties.map((each) => {
    const [key = '', value = ''] = each.split('=');
    return { key, value };
  });

describe('the place that a property had before (#623)', () => {
  const [OWNER_, PHASE, STATUS] = ['Owner=Sales', 'Phase=Draft', 'Status=Open'] as const;
  it.each([
    { what: 'nothing', before: [OWNER_, PHASE], now: [OWNER_, PHASE], places: [0, 1] },
    { what: 'one before it that goes', before: [OWNER_, PHASE], now: [PHASE], places: [1] },
    {
      what: 'one before it that comes',
      before: [PHASE],
      now: [OWNER_, PHASE],
      places: [undefined, 0],
    },
    {
      what: 'a move',
      before: [OWNER_, PHASE, STATUS],
      now: [STATUS, OWNER_, PHASE],
      places: [2, 0, 1],
    },
    {
      what: 'one that goes and one that comes',
      before: [OWNER_, PHASE],
      now: [PHASE, STATUS],
      places: [1, undefined],
    },
    {
      what: 'another value and another name',
      before: [OWNER_, PHASE, STATUS],
      now: ['Owner=Ann', 'Stage=Draft', STATUS],
      places: [0, 1, 2],
    },
    {
      what: 'a name that makes it equal to the next',
      before: ['a=1', 'b=1'],
      now: ['b=1', 'b=1'],
      places: [0, 1],
    },
    {
      what: 'a new name and a new value at its place',
      before: [OWNER_, PHASE],
      now: [OWNER_, 'Cost=1'],
      places: [0, undefined],
    },
    {
      what: 'a new name over an empty value',
      before: [OWNER_, 'Phase='],
      now: [OWNER_, 'Cost='],
      places: [0, undefined],
    },
    {
      what: 'one before two that are equal',
      before: [OWNER_, PHASE, STATUS, PHASE],
      now: [PHASE, STATUS, PHASE],
      places: [1, 2, 3],
    },
    {
      what: 'one of two that are equal',
      before: [PHASE, STATUS, PHASE],
      now: [STATUS, PHASE],
      places: [1, undefined],
    },
    {
      what: 'one more that is equal',
      before: [PHASE, STATUS],
      now: [PHASE, STATUS, PHASE],
      places: [0, 1, undefined],
    },
  ])('is known after $what', ({ before, now, places }) => {
    expect(placesBefore(list(...before), list(...now), false)).toEqual(places);
  });

  it('is told by the name alone for several objects, whose values may come to agree', () => {
    const [before, now] = [
      [
        { key: 'Owner', value: 'Sales' },
        { key: 'Phase', value: undefined },
      ],
      list('Phase=Draft', 'Status=Open', 'Phase=Final'),
    ];
    expect(placesBefore(before, now, true)).toEqual([1, undefined, undefined]);
    expect(placesBefore(before, now, false)).toEqual([undefined, undefined, undefined]);
    expect(placesBefore(list('Phase=Draft'), list('Stage=Draft'), true)).toEqual([undefined]);
  });
});

type Single = Extract<Operation, { type: 'setProperty' | 'removeProperty' | 'moveProperty' }>;
/** What an operation on one property leaves of the properties. */
function after(properties: readonly Property[], operation: Single): Property[] {
  if (operation.type === 'moveProperty') {
    const moved = properties.slice(operation.from, operation.from + 1);
    return properties.toSpliced(operation.from, 1).toSpliced(operation.to, 0, ...moved);
  }
  return properties.flatMap((each, at) =>
    at !== operation.index
      ? [each]
      : operation.type === 'removeProperty'
        ? []
        : [{ key: operation.key ?? each.key, value: operation.value ?? each.value }],
  );
}

/** The properties of the concepts as stored; the version of one follows from them. */
function appApi(first: Readonly<Record<string, readonly Property[]>>) {
  const stored = new Map(Object.entries(first));
  const of = (id: string) => stored.get(id) ?? [];
  const versionOf = (id: string) => JSON.stringify(of(id));
  const api = {
    of,
    sent: [] as Operation[],
    /** What the reads of a concept to come wait for. */
    reads: new Map<string, Gate>(),
    /** Someone else changes the properties of concepts, which their reads bring. */
    byAnother: async (change: Readonly<Record<string, readonly Property[]>>) => {
      for (const [id, properties] of Object.entries(change)) {
        stored.set(id, properties);
      }
      act(() => {
        FakeEventSource.opened.at(-1)?.emit('change', {
          lastChange: { by: 'other', at: '2026-12-28T10:00:00.000Z', operation: 'setProperties' },
          operations: ['setProperties'],
        });
      });
      await readsSettled();
    },
  };
  server.use(
    http.get(`*/api/models/${MODEL}/concepts/:id`, async ({ params }) => {
      const id = String(params.id);
      await api.reads.get(id)?.passed;
      const [concept, version] = [fixtures.concepts[id], versionOf(id)];
      return HttpResponse.json({ ...concept, id, version, properties: of(id) });
    }),
    http.get(`*/api/models/${MODEL}/property-values`, () => HttpResponse.json({ values: [] })),
    http.post(`*/api/models/${MODEL}/operations`, async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      api.sent.push(operation);
      const singles = (
        operation.type === 'compound' ? operation.operations : [operation]
      ) as Single[];
      const idOf = ({ target }: Single) => ('id' in target ? target.id : '');
      if (singles.some((each) => each.expected !== versionOf(idOf(each)))) {
        return HttpResponse.json({ ...recorded.conflictError, conflicts: [] }, { status: 409 });
      }
      for (const each of singles) {
        stored.set(idOf(each), after(of(idOf(each)), each));
      }
      return HttpResponse.json({
        ...recorded.renameResult,
        versions: singles.map((each) => ({ target: each.target, version: versionOf(idOf(each)) })),
        inverse: operation,
      });
    }),
  );
  return api;
}

const concept = (id: string): Selected => ({
  id,
  kind: 'element',
  type: 'BusinessActor',
  label: id,
});
function Choose({ name, selection, kept }: { name: string; selection: Selected[]; kept: boolean }) {
  const { select } = useWorkbench();
  const choose = () => {
    select(selection, kept);
  };
  return <button onClick={choose}>{name}</button>;
}
/** The Properties tab of the classic shell; `Keep` leaves the first concept of several, by itself. */
async function classic(...ids: readonly string[]) {
  const { client } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      <Notices />
      <Choose name="Choose" selection={ids.map(concept)} kept={false} />
      <Choose name="Keep" selection={ids.slice(0, 1).map(concept)} kept />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  fireEvent.click(await screen.findByRole('tab', { name: 'Properties' }));
  await readsSettled();
  return client;
}
async function touch(id: string) {
  renderWithProviders(
    <EditingProvider modelId={MODEL} canEdit>
      <Notices />
      <PropertyList modelId={MODEL} object={concept(id)} canEdit />
    </EditingProvider>,
  );
  await readsSettled();
}

const table = () => screen.getByRole('table', { name: 'User properties' });
/** The rows of the classic table by their text. */
const classicRow = (name: RegExp) => within(table()).getByRole('row', { name });

/** A shell: how it shows a concept, opens a cell of a row, and tells which row a cell stands in. */
const SHELLS = [
  {
    shell: 'classic',
    show: () => classic(CLIENT),
    open: (row: number, column: 'name' | 'value') => {
      const cells = within(table()).getAllByRole('row')[row + 1]?.querySelectorAll('td');
      fireEvent.doubleClick(cells?.[column === 'name' ? 1 : 2] ?? table());
      return screen.getByRole<HTMLInputElement>('combobox', { name: `Property ${column}` });
    },
    label: 'Property value',
    rowOf: (field: HTMLElement) => {
      const row = field.closest('tr');
      return { at: (row?.rowIndex ?? 0) - 1, name: row?.querySelectorAll('td')[1]?.textContent };
    },
  },
  {
    shell: 'touch',
    show: () => touch(CLIENT),
    open: (row: number, column: 'name' | 'value') => {
      const fields = screen
        .getByRole('list', { name: 'User properties' })
        .children[row]?.querySelectorAll('input');
      const field = fields?.[column === 'name' ? 0 : 1];
      if (field === undefined) {
        throw new Error(`No row ${String(row)}`);
      }
      field.focus();
      return field;
    },
    label: 'Value of Phase',
    rowOf: (field: HTMLElement) => {
      const row = field.closest('li');
      return {
        at: [...(row?.parentElement?.children ?? [])].indexOf(row ?? field),
        name: row?.querySelector('input')?.value,
      };
    },
  },
] as const;

const type = (field: HTMLElement, value: string) => {
  fireEvent.input(field, { target: { value } });
};

describe.each(SHELLS)('a value that is typed in the $shell shell (#623)', (shell) => {
  const THREE = ['Owner=Sales', 'Phase=Draft', 'Status=Open'];
  /** Types `Fin` as the value of the property in a row. */
  async function typed(row: number, ...properties: readonly string[]) {
    const api = appApi({ [CLIENT]: list(...properties) });
    const version = JSON.stringify(api.of(CLIENT));
    await shell.show();
    const field = shell.open(row, 'value');
    type(field, 'Fin');
    return { api, field, version };
  }
  const goesOn = (field: HTMLInputElement, at: number) => {
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Fin');
    expect(shell.rowOf(field)).toEqual({ at, name: 'Phase' });
    expect(notices()).toEqual([]);
  };

  it.each([
    { what: 'removes the one before it', now: ['Phase=Draft', 'Status=Open'], at: 0 },
    { what: 'removes the one after it', now: ['Owner=Sales', 'Phase=Draft'], at: 1 },
    { what: 'adds one before it', now: ['Cost=1', ...THREE], at: 2 },
    { what: 'changes the one before it', now: ['Owner=Ann', ...THREE.slice(1)], at: 1 },
    { what: 'moves it', now: ['Status=Open', 'Owner=Sales', 'Phase=Draft'], at: 2 },
  ])('stays with its property when someone else $what', async ({ now, at }) => {
    const { api, field, version } = await typed(1, ...THREE);
    await api.byAnother({ [CLIENT]: list(...now) });
    goesOn(field, at);

    type(field, 'Final');
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
    // It names the property at the version that the typing began on, which is a conflict by now (ADR-0014).
    expect(api.sent).toMatchObject([
      { type: 'setProperty', index: 1, value: 'Final', expected: version },
    ]);
    expect(notices()[0]).toMatch(CONFLICT);
    expect(api.of(CLIENT)).toEqual(list(...now));
  });

  it('stays with the second of two equal properties', async () => {
    const { api, field } = await typed(2, 'Owner=Sales', 'Phase=Draft', 'Phase=Draft');
    await api.byAnother({ [CLIENT]: list('Phase=Draft', 'Phase=Draft') });
    goesOn(field, 1);
  });

  it.each([
    { what: 'it was removed', row: 1, before: THREE, now: ['Owner=Sales', 'Status=Open'] },
    {
      what: 'another one stands at its place',
      row: 1,
      before: THREE,
      now: ['Owner=Sales', 'Cost=1', 'Status=Open'],
    },
    {
      what: 'one of two equal ones was, which may be it',
      row: 0,
      before: ['Phase=Draft', 'Phase=Draft', 'Status=Open'],
      now: ['Phase=Draft', 'Status=Open'],
    },
  ])('is dropped with its notice when $what', async ({ row, before, now }) => {
    const { api, field } = await typed(row, ...before);
    await api.byAnother({ [CLIENT]: list(...now) });
    expect(field.isConnected).toBe(false);
    expect(screen.queryByDisplayValue('Fin')).toBeNull();
    expect(notices()).toEqual([dropped(`${shell.label} "Fin"`)]);
    expect(api.sent).toEqual([]);
    expect(api.of(CLIENT)).toEqual(list(...now));
  });

  it("applies after the user's own edit of the name of its property, which is read meanwhile", async () => {
    const api = appApi({ [CLIENT]: list(...THREE) });
    await shell.show();
    const reads = gate();
    api.reads.set(CLIENT, reads);
    const name = shell.open(1, 'name');
    type(name, 'Stage');
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => {
      expect(api.of(CLIENT)[1]?.key).toBe('Stage');
    });
    const field = shell.open(1, 'value');
    type(field, 'Fin');
    reads.open();
    await readsSettled();
    expect(document.activeElement).toBe(field);
    expect(shell.rowOf(field)).toEqual({ at: 1, name: 'Stage' });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(api.of(CLIENT)).toEqual(list('Owner=Sales', 'Stage=Fin', 'Status=Open'));
    });
    expect(notices()).toEqual([]);
  });
});

describe.each(SHELLS)(
  'a property that the user changes twice in the $shell shell (#623)',
  (shell) => {
    it('is still the same when one read brings its new name and its new value', async () => {
      const api = appApi({ [CLIENT]: list('Owner=Sales', 'Phase=Draft', 'Status=Open') });
      await shell.show();
      const reads = gate();
      api.reads.set(CLIENT, reads);
      const enter = async (column: 'name' | 'value', text: string) => {
        const field = shell.open(1, column);
        type(field, text);
        fireEvent.keyDown(field, { key: 'Enter' });
        await waitFor(() => {
          expect(api.of(CLIENT)[1]).toMatchObject({ [column === 'name' ? 'key' : 'value']: text });
        });
      };
      await enter('name', 'Stage');
      await enter('value', 'Fin');
      const field = shell.open(1, 'name');
      type(field, 'Step');
      reads.open();
      await readsSettled();
      expect(field.isConnected).toBe(true);
      expect(document.activeElement).toBe(field);
      fireEvent.keyDown(field, { key: 'Enter' });
      await waitFor(() => {
        expect(api.of(CLIENT)).toEqual(list('Owner=Sales', 'Step=Fin', 'Status=Open'));
      });
      expect(notices()).toEqual([]);
    });
  },
);

describe('what else the user has under hand in the list of properties (#623)', () => {
  const [BEFORE, NOW] = [
    list('Owner=Sales', 'Phase=Draft', 'Status=Open'),
    list('Phase=Draft', 'Status=Open'),
  ];

  it('the selected row stays with its property, which Remove then takes', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await classic(CLIENT);
    fireEvent.click(classicRow(/^Phase/));
    await api.byAnother({ [CLIENT]: NOW });
    expect(classicRow(/^Phase/).getAttribute('aria-selected')).toBe('true');
    expect(classicRow(/^Status/).getAttribute('aria-selected')).toBe('false');
    // A choice with Shift goes from there.
    fireEvent.click(classicRow(/^Status/), { shiftKey: true });
    expect(classicRow(/^Phase/).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(classicRow(/^Phase/));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(api.of(CLIENT)).toEqual(list('Status=Open'));
    });
  });

  it.each([
    {
      shell: 'classic',
      choose: async () => {
        await classic(CLIENT);
        fireEvent.click(classicRow(/^Status/));
      },
      left: () => {
        expect(classicRow(/^Cost/).getAttribute('aria-selected')).toBe('false');
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Remove' }).disabled).toBe(
          true,
        );
      },
    },
    {
      shell: 'touch',
      choose: async () => {
        await touch(CLIENT);
        fireEvent.click(screen.getByRole('button', { name: 'Actions of Status' }));
        await screen.findByRole('menuitem', { name: 'Remove' });
      },
      left: () => {
        expect(screen.queryByRole('menuitem')).toBeNull();
      },
    },
  ])('nothing is chosen in the $shell shell when another one stands in its place', async (each) => {
    const api = appApi({ [CLIENT]: BEFORE });
    await each.choose();
    await api.byAnother({ [CLIENT]: list('Owner=Sales', 'Phase=Draft', 'Cost=1') });
    await waitFor(each.left);
  });

  it('Tab goes on from where the property is by then', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await classic(CLIENT);
    const [{ open }] = SHELLS;
    const field = open(1, 'value');
    await api.byAnother({ [CLIENT]: list('Cost=1', 'Owner=Sales', 'Phase=Draft', 'Status=Open') });
    fireEvent.keyDown(field, { key: 'Tab' });
    const next = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property name' });
    expect(next.value).toBe('Status');
  });

  it('a row that is dragged stays with its property, which the drop then moves', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await classic(CLIENT);
    const data = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: '',
      types: ['application/x-webarchi-properties'],
      setData: (format: string, value: string) => data.set(format, value),
      getData: (format: string) => data.get(format) ?? '',
    };
    fireEvent.dragStart(classicRow(/^Phase/), { dataTransfer });
    // The user chooses nothing by it, as another row that is selected meanwhile would be moved.
    fireEvent.click(classicRow(/^Owner/));
    await api.byAnother({ [CLIENT]: NOW });
    fireEvent.drop(table(), { dataTransfer });
    await waitFor(() => {
      expect(api.of(CLIENT)).toEqual(list('Status=Open', 'Phase=Draft'));
    });
  });

  it('the arrow keys go on from where the row is by then', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await classic(CLIENT);
    fireEvent.click(classicRow(/^Phase/));
    await api.byAnother({ [CLIENT]: NOW });
    fireEvent.keyDown(classicRow(/^Phase/), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(classicRow(/^Status/));
    expect(classicRow(/^Status/).getAttribute('aria-selected')).toBe('true');
    expect(classicRow(/^Phase/).getAttribute('aria-selected')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(api.of(CLIENT)).toEqual(list('Phase=Draft'));
    });
  });

  it('the table has a row for the keys once the selected one is gone', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await classic(CLIENT);
    fireEvent.click(classicRow(/^Owner/));
    await api.byAnother({ [CLIENT]: NOW });
    expect(classicRow(/^Phase/).getAttribute('aria-selected')).toBe('false');
    expect(classicRow(/^Phase/).tabIndex).toBe(0);
  });

  it.each([
    { what: 'Move Up', now: ['Status=Open', 'Cost=1', 'Phase=Draft', 'Owner=Sales'], place: 1 },
    { what: 'Move Down', now: ['Phase=Draft', 'Status=Open', 'Owner=Sales', 'Cost=1'], place: 1 },
  ])(
    '$what of an open menu of the touch shell moves its property from where it is by then',
    async ({ what, now, place }) => {
      const api = appApi({ [CLIENT]: BEFORE });
      await touch(CLIENT);
      fireEvent.click(screen.getByRole('button', { name: 'Actions of Phase' }));
      await api.byAnother({ [CLIENT]: list(...now) });
      fireEvent.click(await screen.findByRole('menuitem', { name: what }));
      await waitFor(() => {
        expect(api.sent).toHaveLength(1);
      });
      await readsSettled();
      expect(api.of(CLIENT).findIndex(({ key }) => key === 'Phase')).toBe(place);
      const others = (of: readonly Property[]) => of.filter(({ key }) => key !== 'Phase');
      expect(others(api.of(CLIENT))).toEqual(others(list(...now)));
    },
  );

  it('an open menu of the touch shell stays with its property, and closes when that goes', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await touch(CLIENT);
    fireEvent.click(screen.getByRole('button', { name: 'Actions of Phase' }));
    await api.byAnother({ [CLIENT]: NOW });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => {
      expect(api.of(CLIENT)).toEqual(list('Status=Open'));
    });
    await readsSettled();
    fireEvent.click(screen.getByRole('button', { name: 'Actions of Status' }));
    await screen.findByRole('menuitem', { name: 'Remove' });
    await api.byAnother({ [CLIENT]: [] });
    await waitFor(() => {
      expect(screen.queryByRole('menuitem')).toBeNull();
    });
  });
});

describe('a cell of several objects in the classic shell (#623)', () => {
  const both = (...properties: readonly string[]) => ({
    [CLIENT]: list(...properties, 'Phase=Draft', 'Status=Open'),
    [CUSTOMER]: list('Phase=Final', ...properties, 'Status=Open'),
  });
  async function typed(...properties: readonly string[]) {
    const api = appApi(both(...properties));
    await classic(CLIENT, CUSTOMER);
    fireEvent.doubleClick(screen.getByRole('cell', { name: '(multiple values)' }));
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    type(field, 'Fin');
    return { api, field };
  }
  const goesOn = (field: HTMLInputElement, name: string) => {
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Fin');
    expect(field.closest('tr')?.querySelectorAll('td')[1]?.textContent).toBe(name);
    expect(notices()).toEqual([]);
  };

  it('is one of one object when they are two figures of one concept', async () => {
    const api = appApi(both());
    await classic(CLIENT, CLIENT);
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'Draft' }));
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    type(field, 'Fin');
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(api.sent.map(({ type: of }) => of)).toEqual(['setProperty']);
    });
    expect(api.of(CLIENT)).toEqual(list('Phase=Fin', 'Status=Open'));
  });

  it('stays with its name when one of them loses another property', async () => {
    const { api, field } = await typed('Owner=Sales');
    await api.byAnother({ [CUSTOMER]: list('Phase=Final', 'Status=Open') });
    goesOn(field, 'Phase');
  });

  it('stays with its name, and applies, when only one of them is left', async () => {
    const { api, field } = await typed();
    // The one that is left shows every property that it has.
    const alone = list('Owner=Sales', 'Phase=Draft', 'Status=Open');
    await api.byAnother({ [CLIENT]: alone });
    fireEvent.keyDown(field, { key: 'Escape' });
    fireEvent.doubleClick(screen.getByRole('cell', { name: '(multiple values)' }));
    const again = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    type(again, 'Fin');
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    await readsSettled();
    goesOn(again, 'Phase');
    fireEvent.keyDown(again, { key: 'Enter' });
    await waitFor(() => {
      expect(api.of(CLIENT)).toEqual(list('Owner=Sales', 'Phase=Fin', 'Status=Open'));
    });
  });

  /** Changes the name of a row, and goes on to its value with Tab, where `Fin` is typed. */
  async function renamed(api: ReturnType<typeof appApi>, from: string, to: string) {
    fireEvent.doubleClick(screen.getByRole('cell', { name: from }));
    const name = screen.getByRole('combobox', { name: 'Property name' });
    type(name, to);
    fireEvent.keyDown(name, { key: 'Tab' });
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    type(field, 'Fin');
    await waitFor(() => {
      expect(api.of(CUSTOMER).some(({ key }) => key === from)).toBe(false);
    });
    return field;
  }

  it.each([
    { what: 'has others after it', properties: ['Phase=Draft', 'Status=Open'], to: 'Stage' },
    { what: 'is the only one', properties: ['Phase=Draft'], to: 'Stage' },
    { what: 'gets the name of another', properties: ['Owner=A', 'Phase=Draft'], to: 'Owner' },
  ])(
    'stays while an own edit of its name is read for one after the other, when it $what',
    async ({ properties, to }) => {
      const api = appApi({ [CLIENT]: list(...properties), [CUSTOMER]: list(...properties) });
      const client = await classic(CLIENT, CUSTOMER);
      const readOf = (state: string) =>
        waitFor(() => {
          const { queryKey } = conceptQuery(MODEL, CLIENT);
          expect(client.getQueryState(queryKey)?.fetchStatus).toBe(state);
        });
      const [first, second] = [gate(), gate()];
      api.reads.set(CLIENT, first).set(CUSTOMER, second);
      const field = await renamed(api, 'Phase', to);
      await readOf('fetching');
      first.open();
      await readOf('idle');
      await nextTask();
      // The table is as it was until both are read.
      goesOn(field, 'Phase');
      second.open();
      await readsSettled();
      goesOn(field, to);
      fireEvent.keyDown(field, { key: 'Enter' });
      const place = properties.indexOf('Phase=Draft');
      await waitFor(() => {
        expect(api.of(CUSTOMER)[place]).toEqual({ key: to, value: 'Fin' });
      });
      expect(api.of(CLIENT)[place]).toEqual({ key: to, value: 'Fin' });
      expect(notices()).toEqual([]);
    },
  );

  it('is dropped with its notice when its property goes, also when it was opened after an own edit', async () => {
    const api = appApi(both('Owner=Sales'));
    await classic(CLIENT, CUSTOMER);
    const reads = gate();
    api.reads.set(CLIENT, reads);
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'Sales' }));
    const own = screen.getByRole('combobox', { name: 'Property value' });
    type(own, 'Ann');
    fireEvent.keyDown(own, { key: 'Enter' });
    await waitFor(() => {
      expect(api.of(CUSTOMER)[1]?.value).toBe('Ann');
    });
    fireEvent.doubleClick(screen.getByRole('cell', { name: '(multiple values)' }));
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    type(field, 'Fin');
    reads.open();
    await readsSettled();
    goesOn(field, 'Phase');

    await api.byAnother({ [CUSTOMER]: list('Owner=Ann', 'Status=Open') });
    expect(field.isConnected).toBe(false);
    expect(screen.queryByDisplayValue('Fin')).toBeNull();
    expect(notices()).toEqual([dropped('Property value "Fin"')]);
  });
});
