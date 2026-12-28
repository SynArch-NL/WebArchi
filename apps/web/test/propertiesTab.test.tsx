// @vitest-environment happy-dom

// The Properties tab edited in place (iteration 10), as Archi's UserPropertiesSection: cells
// edited inline with Enter, Tab, and Escape; New after the selected row with its name edited at
// once; New Multiple...; Remove; dragging and sorting; links; and the keys that several selected
// objects share.

import { focusManager } from '@tanstack/react-query';
import { useState } from 'react';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ConceptDetails, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { PropertiesTab } from '../src/workbench/properties/PropertiesTab.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type ModelAccess,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const client = fixtures.concepts['1337'];
const customer = fixtures.concepts['521'];
if (client === undefined || customer === undefined) {
  throw new Error('The fixtures lack Client or Customer');
}

const asSelected = (concept: ConceptDetails): Selected => ({
  id: concept.id,
  kind: concept.kind,
  type: concept.type,
  label: concept.label,
});

/** Concepts with properties, as their read answers them, which a test can change. */
function withProperties(...concepts: ConceptDetails[]) {
  const current = new Map(concepts.map((concept) => [concept.id, concept]));
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) => {
      const concept = current.get(String(params.conceptId));
      return concept === undefined
        ? HttpResponse.json({ statusCode: 404, message: 'No concept' }, { status: 404 })
        : HttpResponse.json(concept);
    }),
  );
  return current;
}

function editingRoutes(after?: () => void) {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      after?.();
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/property-values', ({ request }) => {
      const key = new URL(request.url).searchParams.get('key');
      return HttpResponse.json({ values: key === 'owner' ? ['Ann', 'Bob'] : [] });
    }),
  );
  return sent;
}

function Choose({ selection }: { selection: readonly Selected[] }) {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select(selection);
      }}
    >
      Choose
    </button>
  );
}

/** A drag event with the drag data that the test holds, so that the test sees what it was set. */
function dispatchDrag(target: Element, type: string, dataTransfer: object) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: -1 });
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const READER: ModelAccess = { role: 'reader', manage: false };
const READ_ONLY = 'You may read this model, not change it.';

/** The tab with the access that the test gives, and a button that makes the user a reader. */
function WithAccess({ access, chosen }: { access: ModelAccess; chosen: readonly Selected[] }) {
  const [shown, setShown] = useState(access);
  return (
    <WorkbenchProvider access={shown} modelId={fixtures.MODEL_ID}>
      <UndoRedo />
      <Notices />
      <Choose selection={chosen} />
      <button
        type="button"
        onClick={() => {
          setShown(READER);
        }}
      >
        Make reader
      </button>
      <PropertiesTab />
    </WorkbenchProvider>
  );
}

function renderTab(chosen: readonly Selected[], access: ModelAccess = OWNER) {
  renderWithProviders(<WithAccess access={access} chosen={chosen} />);
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
}

const properties = [
  { key: 'owner', value: 'Ann' },
  { key: 'link', value: 'See https://example.org/page' },
  { key: 'status', value: 'draft' },
];

const table = () => screen.getByRole('table', { name: 'User properties' });
const bodyRows = () => within(table()).getAllByRole('row').slice(1);
const cell = (row: number, column: number) => {
  const cells = bodyRows()[row]?.querySelectorAll('td');
  const found = cells?.[column];
  if (found === undefined) {
    throw new Error(`No cell ${String(row)}, ${String(column)}`);
  }
  return found;
};

describe('the Properties tab', () => {
  it('edits a value inline with Enter, offering the values used with the key', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(0, 2));
    const field = screen.getByRole('combobox', { name: 'Property value' });
    expect(field).toHaveProperty('value', 'Ann');
    await waitFor(() => {
      const list = document.getElementById(field.getAttribute('list') ?? '');
      expect(Array.from(list?.querySelectorAll('option') ?? [], (option) => option.value)).toEqual([
        'Ann',
        'Bob',
      ]);
    });
    fireEvent.change(field, { target: { value: 'Bob' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      operation: {
        type: 'setProperty',
        target: { kind: 'concept', id: client.id },
        index: 0,
        value: 'Bob',
        expected: client.version,
      },
    });
    await screen.findByRole('button', { name: 'Undo Set Property Value' });
  });

  it('goes on to the value with Tab, and cancels with Escape', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(2, 1));
    const name = screen.getByRole('combobox', { name: 'Property name' });
    fireEvent.change(name, { target: { value: 'state' } });
    fireEvent.keyDown(name, { key: 'Tab' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'setProperty', index: 2, key: 'state' });
    const value = screen.getByRole('combobox', { name: 'Property value' });
    fireEvent.change(value, { target: { value: 'final' } });
    fireEvent.keyDown(value, { key: 'Escape' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('applies a name and then its value in a row, the value expecting the version after the name', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(2, 1));
    const name = screen.getByRole('combobox', { name: 'Property name' });
    fireEvent.change(name, { target: { value: 'state' } });
    fireEvent.keyDown(name, { key: 'Tab' });
    const value = screen.getByRole('combobox', { name: 'Property value' });
    fireEvent.change(value, { target: { value: 'final' } });
    fireEvent.keyDown(value, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // The panel has not read Client again: the value is built on the version it read, and sent on
    // the version that the name produced.
    expect(sent[0]?.operation).toMatchObject({ expected: client.version });
    expect(sent[1]?.operation).toMatchObject({
      type: 'setProperty',
      index: 2,
      value: 'final',
      expected: recorded.renameResult.versions[0]?.version,
    });
  });

  it('adds a property after the selected row and edits its name at once', async () => {
    const current = withProperties({ ...client, properties });
    const sent = editingRoutes(() => {
      current.set(client.id, {
        ...client,
        properties: [
          properties[0] ?? { key: '', value: '' },
          { key: '', value: '' },
          ...properties.slice(1),
        ],
      });
    });
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.click(bodyRows()[0] ?? table());
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'addProperty',
      target: { kind: 'concept', id: client.id },
      index: 1,
      key: '',
      value: '',
      expected: client.version,
    });
    const name = await screen.findByRole('combobox', { name: 'Property name' });
    expect(bodyRows()[1]?.contains(name)).toBe(true);
    expect(cell(1, 2).textContent).toBe('');
  });

  it('leaves the focus where the user took it while the new property was written (#262)', async () => {
    const current = withProperties({ ...client, properties });
    // The write's answer waits until the test lets it, with the new row in the read after it.
    let answer: (() => void) | undefined;
    server.use(
      http.post('*/api/models/:modelId/operations', async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        current.set(client.id, { ...client, properties: [...properties, { key: '', value: '' }] });
        return HttpResponse.json(recorded.renameResult);
      }),
    );
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(answer).toBeDefined();
    });
    // Another field of the workbench, such as the model tree's filter, takes the focus meanwhile.
    const elsewhere = document.createElement('input');
    elsewhere.setAttribute('aria-label', 'Elsewhere');
    document.body.append(elsewhere);
    try {
      act(() => {
        elsewhere.focus();
      });
      answer?.();
      await waitFor(() => {
        expect(bodyRows()).toHaveLength(properties.length + 1);
      });
      // The new row is selected, without its editor, which would have taken the focus.
      expect(screen.queryByRole('combobox', { name: 'Property name' })).toBeNull();
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });

  it('removes the selected rows, and sorts by the Name header', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.click(bodyRows()[0] ?? table());
    fireEvent.click(bodyRows()[2] ?? table(), { ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProperties',
      target: { kind: 'concept', id: client.id },
      properties: [properties[1]],
      expected: client.version,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({ type: 'sortProperties' });
  });

  it('moves a row by dragging it before another', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    // An editor's rows are draggable (#412).
    expect(bodyRows()[0]?.getAttribute('draggable')).toBe('true');
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-webarchi-properties'],
      effectAllowed: 'move',
      setData: (format: string, value: string) => data.set(format, value),
      getData: (format: string) => data.get(format) ?? '',
    };
    fireEvent.dragStart(bodyRows()[0] ?? table(), { dataTransfer });
    fireEvent.dragOver(bodyRows()[2] ?? table(), { dataTransfer, clientY: -1 });
    fireEvent.drop(bodyRows()[2] ?? table(), { dataTransfer });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'moveProperty', from: 0, to: 1 });
  });

  it('drags no row for a reader: nothing is tried and no message appears (#412)', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)], READER);
    await screen.findByRole('table', { name: 'User properties' });
    for (const row of bodyRows()) {
      expect(row.getAttribute('draggable')).toBe('false');
    }
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-webarchi-properties'],
      effectAllowed: 'all',
      dropEffect: 'move',
      setData: (format: string, value: string) => data.set(format, value),
      getData: (format: string) => data.get(format) ?? '',
    };
    // A drag that a browser starts all the same is cancelled, and carries nothing.
    expect(dispatchDrag(bodyRows()[0] ?? table(), 'dragstart', dataTransfer).defaultPrevented).toBe(
      true,
    );
    expect(data.size).toBe(0);
    // A drag of rows, as from another window, is not taken: nothing drops here.
    data.set('application/x-webarchi-properties', '0');
    expect(dispatchDrag(bodyRows()[2] ?? table(), 'dragover', dataTransfer).defaultPrevented).toBe(
      false,
    );
    expect(dataTransfer.dropEffect).toBe('none');
    expect(bodyRows()[2]?.hasAttribute('data-drop-before')).toBe(false);
    // A drop that arrives all the same moves nothing.
    fireEvent.drop(bodyRows()[2] ?? table(), { dataTransfer });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sent).toEqual([]);
    expect(screen.queryByText(READ_ONLY)).toBeNull();
  });

  it('moves nothing when the user becomes a reader during the drag (#412)', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    expect(bodyRows()[0]?.getAttribute('draggable')).toBe('true');
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-webarchi-properties'],
      effectAllowed: 'move',
      dropEffect: 'move',
      setData: (format: string, value: string) => data.set(format, value),
      getData: (format: string) => data.get(format) ?? '',
    };
    fireEvent.dragStart(bodyRows()[0] ?? table(), { dataTransfer });
    fireEvent.dragOver(bodyRows()[2] ?? table(), { dataTransfer, clientY: -1 });
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Make reader' }));
    });
    fireEvent.drop(bodyRows()[2] ?? table(), { dataTransfer });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sent).toEqual([]);
    expect(screen.queryByText(READ_ONLY)).toBeNull();
  });

  it('shows a link in a value, and "(blank)" for a key of white space only', async () => {
    withProperties({ ...client, properties: [...properties, { key: ' ', value: 'x' }] });
    editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    const link = within(bodyRows()[1] ?? table()).getByRole('link', {
      name: 'Open the link in a new tab',
    });
    expect(link.getAttribute('href')).toBe('https://example.org/page');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(cell(3, 1).textContent).toBe('(blank)');
  });

  it('adds keys of the model with New Multiple..., only those an object lacks with Add Unique', async () => {
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    server.use(
      http.get('*/api/models/:modelId/property-keys', () =>
        HttpResponse.json({ keys: ['owner', 'priority'] }),
      ),
    );
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    const opener = screen.getByRole('button', { name: 'New Multiple...' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Add Multiple Properties' });
    await within(dialog).findByRole('checkbox', { name: 'priority' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select All' }));
    const add = within(dialog).getByRole('button', { name: 'Add Unique' });
    add.focus();
    fireEvent.click(add);
    // The focus goes back to what opened the dialog, as from every other one (#305).
    expect(document.activeElement).toBe(opener);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProperties',
      target: { kind: 'concept', id: client.id },
      properties: [...properties, { key: 'priority', value: '' }],
      expected: client.version,
    });
    await screen.findByRole('button', { name: 'Undo Add Properties' });
  });

  it('shows the keys that several objects share, with "(multiple values)" where they differ', async () => {
    withProperties(
      { ...client, properties },
      {
        ...customer,
        properties: [
          { key: 'status', value: 'final' },
          { key: 'owner', value: 'Ann' },
        ],
      },
    );
    const sent = editingRoutes();
    renderTab([asSelected(client), asSelected(customer)]);
    await screen.findByRole('table', { name: 'User properties' });
    expect(bodyRows().map((row) => row.textContent)).toEqual([
      'ownerAnn',
      'status(multiple values)',
    ]);
    // No sorting or dragging for several objects.
    expect(screen.queryByRole('button', { name: 'Name' })).toBeNull();
    fireEvent.doubleClick(cell(1, 2));
    const value = screen.getByRole('combobox', { name: 'Property value' });
    expect(value).toHaveProperty('value', '');
    fireEvent.change(value, { target: { value: 'review' } });
    fireEvent.keyDown(value, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'setProperty',
          target: { kind: 'concept', id: client.id },
          index: 2,
          value: 'review',
          expected: client.version,
        },
        {
          type: 'setProperty',
          target: { kind: 'concept', id: customer.id },
          index: 0,
          value: 'review',
          expected: customer.version,
        },
      ],
    });
  });

  it.each([
    { by: 'Enter', leave: (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Enter' }) },
    { by: 'Tab', leave: (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Tab' }) },
    {
      by: 'Shift+Tab',
      leave: (field: HTMLElement) => fireEvent.keyDown(field, { key: 'Tab', shiftKey: true }),
    },
    { by: 'a press elsewhere', leave: (field: HTMLElement) => fireEvent.blur(field) },
  ])(
    'stores a value that differs between several objects only when the user changed it, left by $by (#632)',
    async ({ leave }) => {
      withProperties(
        { ...client, properties },
        { ...customer, properties: [{ key: 'status', value: 'final' }] },
      );
      const sent = editingRoutes();
      renderTab([asSelected(client), asSelected(customer)]);
      await screen.findByRole('table', { name: 'User properties' });
      const open = () => {
        fireEvent.doubleClick(screen.getByRole('cell', { name: '(multiple values)' }));
        return screen.getByRole('combobox', { name: 'Property value' });
      };
      const untouched = open();
      leave(untouched);
      expect(untouched.isConnected).toBe(false);
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(sent).toEqual([]);

      const emptied = open();
      fireEvent.change(emptied, { target: { value: 'review' } });
      fireEvent.change(emptied, { target: { value: '' } });
      leave(emptied);
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      expect(sent[0]?.operation).toMatchObject({
        type: 'compound',
        operations: [
          { type: 'setProperty', target: { id: client.id }, index: 2, value: '' },
          { type: 'setProperty', target: { id: customer.id }, index: 0, value: '' },
        ],
      });
    },
  );

  it('stores nothing as Tab goes through the cells of several objects (#632)', async () => {
    const both = (owner: string, status: string) => [
      { key: 'owner', value: owner },
      { key: 'status', value: status },
    ];
    withProperties(
      { ...client, properties: both('Ann', 'draft') },
      { ...customer, properties: both('Bob', 'final') },
    );
    const sent = editingRoutes();
    renderTab([asSelected(client), asSelected(customer)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(0, 1));
    const shown: string[] = [];
    for (;;) {
      const field = screen.queryByRole<HTMLInputElement>('combobox');
      if (field === null) {
        break;
      }
      shown.push(field.value);
      fireEvent.keyDown(field, { key: 'Tab' });
    }
    expect(shown).toEqual(['owner', '', 'status', '']);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sent).toEqual([]);
  });

  it('edits no row after a New that was refused, also when the table grows', async () => {
    const current = withProperties({ ...client, properties });
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        // Someone else added a property meanwhile, so the New meets a change.
        current.set(client.id, {
          ...client,
          properties: [...properties, { key: 'theirs', value: '' }],
        });
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }),
    );
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.click(bodyRows()[0] ?? table());
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    // The panel reads the object again and shows the other property; no cell is edited.
    await waitFor(() => {
      expect(bodyRows()).toHaveLength(4);
    });
    expect(screen.queryByRole('combobox', { name: 'Property name' })).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('applies a cell to the row it started on, also when the rows are read again meanwhile', async () => {
    const both = [
      { key: 'a', value: '1' },
      { key: 'b', value: '2' },
      { key: 'c', value: '3' },
    ];
    const current = withProperties(
      { ...client, properties: both },
      { ...customer, properties: both },
    );
    const sent = editingRoutes(() => {
      // The name b became a: the shared keys give one row a, and row c moves up.
      const renamed = both.map((each) => (each.key === 'b' ? { ...each, key: 'a' } : each));
      current.set(client.id, { ...client, properties: renamed });
      current.set(customer.id, { ...customer, properties: renamed });
    });
    renderTab([asSelected(client), asSelected(customer)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(1, 1));
    const name = screen.getByRole('combobox', { name: 'Property name' });
    fireEvent.change(name, { target: { value: 'a' } });
    fireEvent.keyDown(name, { key: 'Tab' });
    await waitFor(() => {
      expect(bodyRows()).toHaveLength(2);
    });
    const value = screen.getByRole('combobox', { name: 'Property value' });
    fireEvent.change(value, { target: { value: 'two' } });
    fireEvent.keyDown(value, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // The value goes to the property that was b, not to c, which now has the row's place.
    expect(sent[1]?.operation).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'setProperty', index: 1, value: 'two' },
        { type: 'setProperty', index: 1, value: 'two' },
      ],
    });
  });

  it('sends a list built before an own edit was read at the version it was built on, so it conflicts', async () => {
    // The panel is not read again in between, as when its read is slow: the list of New
    // Multiple... is built from the properties before the value was changed.
    withProperties({ ...client, properties });
    const sent = editingRoutes();
    server.use(
      http.get('*/api/models/:modelId/property-keys', () =>
        HttpResponse.json({ keys: ['owner', 'priority'] }),
      ),
    );
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(0, 2));
    const value = screen.getByRole('combobox', { name: 'Property value' });
    fireEvent.change(value, { target: { value: 'Bob' } });
    fireEvent.keyDown(value, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'New Multiple...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Multiple Properties' });
    await within(dialog).findByRole('checkbox', { name: 'priority' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'priority' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add Selected' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // Moved on to the version after the value, the list would put Ann back.
    expect(sent[1]?.operation).toMatchObject({
      type: 'setProperties',
      properties: [...properties, { key: 'priority', value: '' }],
      expected: client.version,
    });
  });

  it('applies a cell at the version it was opened on, also when the properties are reordered meanwhile', async () => {
    const current = withProperties({ ...client, properties });
    const sent = editingRoutes();
    renderTab([asSelected(client)]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.doubleClick(cell(0, 2));
    const value = screen.getByRole('combobox', { name: 'Property value' });
    fireEvent.change(value, { target: { value: 'Bob' } });
    // Someone else reorders the properties, and the panel reads them again while the cell is open.
    current.set(client.id, {
      ...client,
      properties: [...properties].reverse(),
      version: 'theirs',
    });
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => {
      expect(cell(0, 1).textContent).toBe('status');
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Property value' }), { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Index 0 at their version would be status: at the version it was opened on, it conflicts.
    expect(sent[0]?.operation).toMatchObject({
      type: 'setProperty',
      index: 0,
      value: 'Bob',
      expected: client.version,
    });
  });
});

describe('the Properties tab of a diagram component (iteration 15)', () => {
  it("edits the properties of a group, which has properties of its own, as Archi's tab does", async () => {
    const sent = editingRoutes();
    const group: Selected = {
      id: '4096',
      kind: 'component',
      type: 'DiagramModelGroup',
      label: 'External Application Services',
      component: { viewId: '4056', id: '4096' },
    };
    renderTab([group]);
    await screen.findByRole('table', { name: 'User properties' });
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'addProperty',
      target: { kind: 'component', id: '4096' },
      key: '',
      value: '',
      expected: fixtures.views['4056']?.versions['4096'],
    });
    // Manage... opens the Properties Manager.
    expect(screen.getByRole('button', { name: 'Manage...' })).toBeTruthy();
  });

  it('shows the tab only when every selected component has properties of its own', async () => {
    const component = (id: string, type: string): Selected => ({
      id,
      kind: 'component',
      type,
      label: id,
      component: { viewId: '4056', id },
    });
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <Choose
          selection={[
            component('4096', 'DiagramModelGroup'),
            component('4116', 'DiagramModelGroup'),
          ]}
        />
        <PropertiesPanel />
      </WorkbenchProvider>,
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    });
    expect(await screen.findByRole('tab', { name: 'Properties' })).toBeTruthy();
    cleanup();
    // A group and a figure of a concept, whose properties are the concept's: the tab would edit
    // the figure, which the app-api refuses, so it does not show.
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <Choose
          selection={[
            component('4096', 'DiagramModelGroup'),
            component('4122', 'DiagramModelArchimateObject'),
          ]}
        />
        <PropertiesPanel />
      </WorkbenchProvider>,
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    });
    expect(await screen.findByRole('tab', { name: 'Appearance' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Properties' })).toBeNull();
  });
});
