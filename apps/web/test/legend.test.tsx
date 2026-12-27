// @vitest-environment happy-dom

// The Legend tab (iteration 13, workset 9), as Archi's LegendSection edits a legend: its tabs, the
// options of the first legend, and an edit of every option under its command's label, which takes
// the other options from the controls and sets them on every selected legend.

import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { viewQuery } from '../src/api/queries.ts';
import { UndoRedo } from '../src/editing/EditingControls.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const LAYERED = '4056';

const legend = (id: string): Selected => ({
  id,
  kind: 'component',
  type: 'DiagramModelLegend',
  label: 'Legend',
  component: { viewId: LAYERED, id },
});

/** The Layered View with three legends: the first lists no relationships, by name, in User colours. */
function withLegends() {
  const content = structuredClone(fixtures.views[LAYERED]);
  if (content === undefined) {
    throw new Error('No Layered View');
  }
  const note = (id: string, value: string, x: number) => ({
    eClass: 'DiagramModelNote',
    id,
    name: 'Legend',
    textAlignment: 1,
    features: [{ eClass: 'Feature', name: 'legend', value }],
    bounds: { eClass: 'Bounds', x, y: 20, width: 210, height: 320 },
  });
  (content.view as unknown as { children: Record<string, unknown>[] }).children.push(
    note('legend-1', 'display=13,rows=10,offset=5,color=2,sort=0', 900),
    note('legend-2', 'display=15,rows=15,offset=0,color=1,sort=1', 1200),
    note('legend-3', 'display=15,rows=15,offset=0,color=1,sort=1', 1500),
  );
  server.use(
    http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
      HttpResponse.json({
        ...content,
        versions: {
          ...content.versions,
          'legend-1': 'v-1',
          'legend-2': 'v-2',
          'legend-3': 'v-3',
        },
      }),
    ),
  );
}

function routes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
  );
  withLegends();
  return sent;
}

function Choose({ name = 'Choose', selection }: { name?: string; selection: readonly Selected[] }) {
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

let queries: QueryClient | undefined;

async function openLegendTab(chosen: readonly Selected[], since: readonly Selected[] = []) {
  ({ client: queries } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <UndoRedo />
      <Choose selection={chosen} />
      <Choose name="Choose since" selection={since} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  ));
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: 'Legend' }));
}

async function lastSent(sent: OperationRequest[], count = 1) {
  await waitFor(() => {
    expect(sent).toHaveLength(count);
  });
  return sent[count - 1]?.operation;
}

const FIRST = {
  elements: true,
  relations: false,
  specializationElements: true,
  specializationRelations: true,
  rowsPerColumn: 10,
  widthOffset: 5,
  colorScheme: 2,
  sortMethod: 0,
};

const setLegend = (id: string, changes: Record<string, unknown>, expected: string) => ({
  type: 'setFormat',
  target: { kind: 'component', id },
  formats: { legend: { ...FIRST, ...changes } },
  expected,
});

describe('the Legend tab (LegendSection)', () => {
  it('follows Main, with the Properties and Appearance, and no Label, Figure, or Image', async () => {
    routes();
    await openLegendTab([legend('legend-1')]);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Legend',
      'Properties',
      'Appearance',
    ]);
    // The legend's own icon in the title.
    expect(screen.getByRole('heading', { name: 'Legend' })).toBeTruthy();
  });

  it('shows the options of the legend', async () => {
    routes();
    await openLegendTab([legend('legend-1')]);
    const concepts = within(await screen.findByRole('group', { name: 'Concepts' }));
    const specializations = within(screen.getByRole('group', { name: 'Specializations' }));
    const checked = (group: typeof concepts) =>
      group.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).checked);
    expect(checked(concepts)).toEqual([true, false]);
    expect(checked(specializations)).toEqual([true, true]);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort' }).value).toBe('0');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Colour Scheme' }).value).toBe(
      '2',
    );
    expect(
      screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Rows per Column' }).value,
    ).toBe('10');
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Width Offset' }).value).toBe(
      '5',
    );
  });

  it('sets each option under its command’s label', async () => {
    // Each is read back as it was before, which the next one is then built on.
    const sent = routes();
    await openLegendTab([legend('legend-1')]);
    const concepts = within(await screen.findByRole('group', { name: 'Concepts' }));
    fireEvent.click(concepts.getByRole('checkbox', { name: 'Relationships' }));
    expect(await lastSent(sent)).toEqual(setLegend('legend-1', { relations: true }, 'v-1'));
    await screen.findByRole('button', { name: 'Undo Legend Relations' });
    await readsSettled();

    const specializations = within(screen.getByRole('group', { name: 'Specializations' }));
    fireEvent.click(specializations.getByRole('checkbox', { name: 'Elements' }));
    expect(await lastSent(sent, 2)).toEqual(
      setLegend('legend-1', { specializationElements: false }, 'v-1'),
    );
    await screen.findByRole('button', { name: 'Undo Legend Elements' });
    await readsSettled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort' }), { target: { value: '1' } });
    expect(await lastSent(sent, 3)).toEqual(setLegend('legend-1', { sortMethod: 1 }, 'v-1'));
    await screen.findByRole('button', { name: 'Undo Legend Sort' });
    await readsSettled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Colour Scheme' }), {
      target: { value: '0' },
    });
    expect(await lastSent(sent, 4)).toEqual(setLegend('legend-1', { colorScheme: 0 }, 'v-1'));
    await screen.findByRole('button', { name: 'Undo Legend Color' });
    await readsSettled();

    const rows = screen.getByRole('spinbutton', { name: 'Rows per Column' });
    fireEvent.change(rows, { target: { value: '3' } });
    fireEvent.keyDown(rows, { key: 'Enter' });
    expect(await lastSent(sent, 5)).toEqual(setLegend('legend-1', { rowsPerColumn: 3 }, 'v-1'));
    await screen.findByRole('button', { name: 'Undo Legend Rows' });
    await readsSettled();

    // A value beyond the spinner's bounds takes the nearest.
    const offset = screen.getByRole('spinbutton', { name: 'Width Offset' });
    fireEvent.change(offset, { target: { value: '500' } });
    fireEvent.keyDown(offset, { key: 'Enter' });
    expect(await lastSent(sent, 6)).toEqual(setLegend('legend-1', { widthOffset: 200 }, 'v-1'));
    await screen.findByRole('button', { name: 'Undo Legend Offset' });
  });

  it('applies typed rows at the version shown when the typing began', async () => {
    const sent = routes();
    await openLegendTab([legend('legend-1')]);
    const rows = await screen.findByRole('spinbutton', { name: 'Rows per Column' });
    // Typing (input events): no change event applies the value before Enter.
    fireEvent.input(rows, { target: { value: '3' } });
    // Someone else changes the legend, and a read brings its new version (after a tick).
    await act(async () => {
      queries?.setQueryData(viewQuery(fixtures.MODEL_ID, LAYERED).queryKey, (old) =>
        old === undefined ? old : { ...old, versions: { ...old.versions, 'legend-1': 'v-later' } },
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    fireEvent.keyDown(rows, { key: 'Enter' });
    expect(await lastSent(sent)).toEqual(setLegend('legend-1', { rowsPerColumn: 3 }, 'v-1'));
  });

  it('expects the version of the options that show, while another edit of them waits (#596)', async () => {
    const sent = routes();
    const first = gate();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        await first.passed;
        return HttpResponse.json(recorded.renameResult);
      }),
    );
    await openLegendTab([legend('legend-1')]);
    const concepts = within(await screen.findByRole('group', { name: 'Concepts' }));
    fireEvent.click(concepts.getByRole('checkbox', { name: 'Relationships' }));
    await lastSent(sent);
    // Someone else changes the legend meanwhile, and a read brings its new version (after a tick).
    await act(async () => {
      queries?.setQueryData(viewQuery(fixtures.MODEL_ID, LAYERED).queryKey, (old) =>
        old === undefined ? old : { ...old, versions: { ...old.versions, 'legend-1': 'v-later' } },
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const rows = screen.getByRole('spinbutton', { name: 'Rows per Column' });
    fireEvent.input(rows, { target: { value: '3' } });
    fireEvent.keyDown(rows, { key: 'Enter' });
    first.open();
    expect(await lastSent(sent, 2)).toEqual(
      setLegend('legend-1', { relations: true, rowsPerColumn: 3 }, 'v-1'),
    );
  });

  it('sets the first legend’s options, with the change, on every selected legend', async () => {
    const sent = routes();
    await openLegendTab([legend('legend-1'), legend('legend-2')]);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Sort' }), {
      target: { value: '1' },
    });
    expect(await lastSent(sent)).toEqual({
      type: 'compound',
      operations: [
        setLegend('legend-1', { sortMethod: 1 }, 'v-1'),
        setLegend('legend-2', { sortMethod: 1 }, 'v-2'),
      ],
    });
  });

  it('applies rows typed for two legends to them, and not to a third one selected since (#571)', async () => {
    const sent = routes();
    const two = [legend('legend-1'), legend('legend-2')];
    await openLegendTab(two, [...two, legend('legend-3')]);
    const rows = await screen.findByRole('spinbutton', { name: 'Rows per Column' });
    fireEvent.input(rows, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose since' }));
    expect(screen.getByRole('spinbutton', { name: 'Rows per Column' })).toHaveProperty(
      'value',
      '10',
    );
    expect(await lastSent(sent)).toEqual({
      type: 'compound',
      operations: [
        setLegend('legend-1', { rowsPerColumn: 3 }, 'v-1'),
        setLegend('legend-2', { rowsPerColumn: 3 }, 'v-2'),
      ],
    });
  });

  it('shows a legend’s formats only on the Appearance tab', async () => {
    routes();
    await openLegendTab([legend('legend-1')]);
    fireEvent.click(screen.getByRole('tab', { name: 'Appearance' }));
    const labels = [...document.querySelectorAll('[role="tabpanel"] span')]
      .map((span) => span.textContent)
      .filter((text) => text.endsWith(':'));
    expect(labels).toEqual([
      'Fill Colour:',
      'Gradient:',
      'Fill Opacity:',
      'Line Colour:',
      'Line Width:',
      'Line Opacity:',
      'Line Style:',
      'Font:',
      'Font Colour:',
    ]);
  });
});
