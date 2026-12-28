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
  });
});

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
    /** Someone else changes the properties of a concept, or deletes it, which its reads bring. */
    byAnother: async (change: Readonly<Record<string, readonly Property[] | undefined>>) => {
      for (const [id, properties] of Object.entries(change)) {
        if (properties === undefined) {
          stored.delete(id);
        } else {
          stored.set(id, properties);
        }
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
  type Single = Extract<Operation, { type: 'setProperty' | 'removeProperty' }>;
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
        const changed =
          each.type === 'removeProperty'
            ? []
            : [{ ...(of(idOf(each))[each.index] ?? { key: '', value: '' }), ...each }];
        stored.set(
          idOf(each),
          of(idOf(each)).toSpliced(
            each.index,
            1,
            ...changed.map(({ key, value }) => ({ key, value })),
          ),
        );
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
  renderWithProviders(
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

  it('the table has a row for the keys once the selected one is gone', async () => {
    const api = appApi({ [CLIENT]: BEFORE });
    await classic(CLIENT);
    fireEvent.click(classicRow(/^Owner/));
    await api.byAnother({ [CLIENT]: NOW });
    expect(classicRow(/^Phase/).getAttribute('aria-selected')).toBe('false');
    expect(classicRow(/^Phase/).tabIndex).toBe(0);
  });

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

  it('stays while an own edit of its name is read for one of them after the other', async () => {
    const api = appApi(both());
    await classic(CLIENT, CUSTOMER);
    const [first, second] = [gate(), gate()];
    api.reads.set(CLIENT, first).set(CUSTOMER, second);
    fireEvent.doubleClick(screen.getByRole('cell', { name: 'Phase' }));
    const name = screen.getByRole('combobox', { name: 'Property name' });
    type(name, 'Stage');
    fireEvent.keyDown(name, { key: 'Tab' });
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'Property value' });
    type(field, 'Fin');
    await waitFor(() => {
      expect(api.of(CLIENT)[0]?.key).toBe('Stage');
    });
    first.open();
    // No name but Status is of both now.
    await waitFor(() => {
      expect(within(table()).getAllByRole('row')).toHaveLength(2);
    });
    expect(document.activeElement).toBe(field);
    second.open();
    await readsSettled();
    goesOn(field, 'Stage');
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(api.of(CUSTOMER)[0]).toEqual({ key: 'Stage', value: 'Fin' });
    });
    expect(api.of(CLIENT)[0]).toEqual({ key: 'Stage', value: 'Fin' });
    expect(notices()).toEqual([]);
  });
});
