// @vitest-environment happy-dom

// The model's appearance defaults (iteration 13, workset 10), in the Colours and Figures tabs of the
// model's properties, as Archi's ColoursPreferencePage and DiagramFiguresPreferencePage choose
// them: a colour chosen with Edit... or a double click, Reset back to Archi's, the derived line
// colours, and a default figure; each one setAppearanceDefaults of the model.

import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { UndoRedo } from '../src/editing/EditingControls.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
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

const model: Selected = {
  id: fixtures.MODEL_ID,
  kind: 'model',
  type: 'ArchimateModel',
  label: 'A',
};

/** The operations sent; the model's appearance defaults as the read answers them. */
function routes(appearance: typeof fixtures.model.appearance = fixtures.model.appearance) {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      return HttpResponse.json({ ...recorded.renameResult, inverse: body.operation });
    }),
    http.get('*/api/models/:modelId', () => HttpResponse.json({ ...fixtures.model, appearance })),
  );
  return sent;
}

function Choose() {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select([model]);
      }}
    >
      Choose
    </button>
  );
}

async function openTab(tab: string) {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <UndoRedo />
      <Choose />
      <PropertiesPanel />
    </WorkbenchProvider>,
  );
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
}

async function lastSent(sent: OperationRequest[], count = 1) {
  await waitFor(() => {
    expect(sent).toHaveLength(count);
  });
  return sent[count - 1]?.operation;
}

const setDefaults = (changes: Partial<typeof fixtures.model.appearance>) => ({
  type: 'setAppearanceDefaults',
  defaults: { ...fixtures.model.appearance, ...changes },
  expected: fixtures.model.version,
});

/** Chooses a colour in the picker, as the browser reports it when it closes. */
function pick(colour: string) {
  const picker = screen.getByLabelText<HTMLInputElement>(/^Choose the colour of/);
  picker.value = colour;
  fireEvent.change(picker);
}

describe('the Colours tab (ColoursPreferencePage)', () => {
  it('follows ARM, with Archi’s groups and the two line colours', async () => {
    routes();
    await openTab('Colours');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Main',
      'Properties',
      'ARM',
      'Colours',
      'Figures',
    ]);
    const tree = screen.getByRole('listbox', { name: 'Default colours for objects' });
    expect([...tree.querySelectorAll('summary')].map((summary) => summary.textContent)).toEqual([
      'Strategy elements',
      'Business elements',
      'Application elements',
      'Technology elements',
      'Physical elements',
      'Motivation elements',
      'Implementation & Migration elements',
      'Other elements',
      'Diagram objects',
    ]);
    expect(within(tree).getByRole('option', { name: 'Junction' })).toBeTruthy();
    expect(within(tree).getByRole('option', { name: 'Legend' })).toBeTruthy();
    expect(within(tree).getByRole('option', { name: 'Element line colour' })).toBeTruthy();
    expect(within(tree).getByRole('option', { name: 'Connection line colour' })).toBeTruthy();
  });

  it('chooses a fill colour with Edit..., marks it, and resets it to Archi’s', async () => {
    const sent = routes();
    await openTab('Colours');
    const edit = screen.getByRole('button', { name: 'Edit...' });
    const reset = screen.getByRole('button', { name: 'Reset' });
    expect(edit).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('option', { name: 'Business Actor' }));
    expect(edit).toHaveProperty('disabled', false);
    // Archi's colour: nothing to reset.
    expect(reset).toHaveProperty('disabled', true);
    fireEvent.click(edit);
    pick('#123456');
    expect(await lastSent(sent)).toEqual(
      setDefaults({ fillColours: { BusinessActor: '#123456' } }),
    );
    await screen.findByRole('button', { name: 'Undo Appearance Defaults' });
  });

  it('shows each item its own colour before the read after an edit, and the one chosen (#305)', async () => {
    const sent = routes();
    await openTab('Colours');
    fireEvent.click(await screen.findByRole('option', { name: 'Business Actor' }));
    const picker = screen.getByLabelText<HTMLInputElement>(/^Choose the colour of/);
    const stored = picker.value;
    let reads = 0;
    server.use(
      http.get('*/api/models/:modelId', () => {
        reads += 1;
        return new Promise<never>(() => undefined);
      }),
    );
    pick('#123456');
    await lastSent(sent);
    await waitFor(() => {
      expect(reads).toBe(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit...' }));
    expect(picker.value).toBe('#123456');
    // Another item with the same colour of Archi's, whose picker is the same one.
    fireEvent.click(screen.getByRole('option', { name: 'Business Role' }));
    expect(picker.value).toBe(stored);
    fireEvent.click(screen.getByRole('button', { name: 'Edit...' }));
    pick('#123456');
    expect(await lastSent(sent, 2)).toMatchObject({
      defaults: { fillColours: { BusinessRole: '#123456' } },
    });
  });

  it('applies what an open picker moved to when another item is chosen, once and to its own item (#571)', async () => {
    const sent = routes();
    await openTab('Colours');
    fireEvent.click(await screen.findByRole('option', { name: 'Business Actor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit...' }));
    const picker = screen.getByLabelText<HTMLInputElement>(/^Choose the colour of/);
    fireEvent.input(picker, { target: { value: '#123456' } });
    fireEvent.click(screen.getByRole('option', { name: 'Business Role' }));
    // A picker with a window of its own closes after that, and reports what the input shows by then.
    fireEvent.change(picker);
    expect(await lastSent(sent)).toMatchObject({
      defaults: { fillColours: { BusinessActor: '#123456' } },
    });
    await screen.findByRole('button', { name: 'Undo Appearance Defaults' });
    expect(sent).toHaveLength(1);
  });

  it('shows the stored colour again after Edit... that was escaped, as after Reset (#305)', async () => {
    const sent = routes({
      ...fixtures.model.appearance,
      fillColours: { BusinessActor: '#123456' },
    });
    await openTab('Colours');
    fireEvent.click(await screen.findByRole('option', { name: 'Business Actor *' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit...' }));
    const picker = screen.getByLabelText<HTMLInputElement>(/^Choose the colour of/);
    // Escape gives the first colour back by an input event, without a change event.
    for (const value of ['#222222', '#123456']) {
      fireEvent.input(picker, { target: { value } });
    }
    routes();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await screen.findByRole('option', { name: 'Business Actor' });
    expect(picker.value).not.toBe('#123456');
    expect(sent).toEqual([]);
  });

  it('marks a colour of the model, resets it, and stores Archi’s own colour as nothing', async () => {
    const sent = routes({
      ...fixtures.model.appearance,
      fillColours: { BusinessActor: '#123456', DiagramModelNote: '#abcdef' },
    });
    await openTab('Colours');
    fireEvent.click(await screen.findByRole('option', { name: 'Business Actor *' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await lastSent(sent)).toEqual(
      setDefaults({ fillColours: { DiagramModelNote: '#abcdef' } }),
    );
    // A double click edits; choosing Archi's own colour removes the model's.
    fireEvent.doubleClick(screen.getByRole('option', { name: 'Note *' }));
    pick('#ffffff');
    expect(await lastSent(sent, 2)).toEqual(
      setDefaults({ fillColours: { BusinessActor: '#123456' } }),
    );
  });

  it('sets the line colours and the derived line colours', async () => {
    const sent = routes();
    await openTab('Colours');
    fireEvent.doubleClick(screen.getByRole('option', { name: 'Element line colour' }));
    pick('#ff0000');
    expect(await lastSent(sent)).toEqual(setDefaults({ elementLineColour: '#ff0000' }));
    fireEvent.doubleClick(screen.getByRole('option', { name: 'Connection line colour' }));
    pick('#00ff00');
    expect(await lastSent(sent, 2)).toEqual(setDefaults({ connectionLineColour: '#00ff00' }));
    const derive = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Derive element line colours from fill colours (default for new objects)',
    });
    expect(derive.checked).toBe(true);
    fireEvent.click(derive);
    expect(await lastSent(sent, 3)).toEqual(setDefaults({ deriveElementLineColours: false }));
  });

  it('stores Archi’s own line colour as nothing, so that Reset stays meaningful', async () => {
    const sent = routes({ ...fixtures.model.appearance, elementLineColour: '#ff0000' });
    await openTab('Colours');
    fireEvent.doubleClick(await screen.findByRole('option', { name: 'Element line colour *' }));
    pick('#5c5c5c');
    expect(await lastSent(sent)).toEqual(setDefaults({ elementLineColour: null }));
  });
});

describe('the Figures tab (DiagramFiguresPreferencePage)', () => {
  it('chooses the default figure of a class, and the first again as nothing', async () => {
    const sent = routes({ ...fixtures.model.appearance, figures: { Goal: 1 } });
    await openTab('Figures');
    expect(
      screen.getByText('Select the default figures to use when creating new elements.'),
    ).toBeTruthy();
    const actor = within(await screen.findByRole('radiogroup', { name: 'Business Actor' }));
    expect(actor.getAllByRole('radio').map((radio) => radio.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
    ]);
    // Every element class but the junction has two figures.
    expect(screen.queryByRole('radiogroup', { name: 'Junction' })).toBeNull();
    fireEvent.click(
      actor.getByRole('radio', { name: 'Business Actor: The figure of the element type' }),
    );
    expect(await lastSent(sent)).toEqual(setDefaults({ figures: { Goal: 1, BusinessActor: 1 } }));
    const goal = within(screen.getByRole('radiogroup', { name: 'Goal' }));
    fireEvent.click(goal.getByRole('radio', { name: 'Goal: The box with an icon' }));
    expect(await lastSent(sent, 2)).toEqual(setDefaults({ figures: {} }));
  });
});
