// @vitest-environment happy-dom

// The Appearance tab of diagram objects, editable (iteration 13, workset 4), as Archi's property
// sections edit: each control applies one setFormat to the shown object with the version of the
// view's read, under the command's label; "Default" stores nothing; "Derive from fill colour"
// turns the line colour off; the font dialog sets the font and its colour together, the default
// view font and black as nothing; a selection of several objects is one compound.

import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { viewQuery } from '../src/api/queries.ts';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { styledView } from './styledView.ts';

useFixtureServer();
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

const LAYERED = '4056';
const versions = fixtures.views[LAYERED]?.versions ?? {};

/** Client's object in the Layered View, and Insurant's beside it; a group. */
const client: Selected = {
  id: '1337',
  kind: 'element',
  type: 'BusinessActor',
  label: 'Client',
  component: { viewId: LAYERED, id: '4071' },
};
const insurant: Selected = {
  id: '1368',
  kind: 'element',
  type: 'BusinessRole',
  label: 'Insurant',
  component: { viewId: LAYERED, id: '4072' },
};
const group: Selected = {
  id: '4096',
  kind: 'component',
  type: 'DiagramModelGroup',
  label: 'External Application Services',
  component: { viewId: LAYERED, id: '4096' },
};

/** The operations sent, answered with a recorded result. */
function editingRoutes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
  );
  return sent;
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

let queries: QueryClient | undefined;

/** Opens the Appearance tab of what is chosen, with a button that chooses `other` instead. */
async function openAppearance(chosen: readonly Selected[], other: readonly Selected[] = []) {
  ({ client: queries } = renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <Choose name="Choose" selection={chosen} />
      <Choose name="Choose another" selection={other} />
      <PropertiesPanel />
    </WorkbenchProvider>,
  ));
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
  });
  fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
}

/** Someone else changes Client's object, and a read brings its new version (after a tick). */
async function laterVersionOfClient() {
  await act(async () => {
    queries?.setQueryData(viewQuery(fixtures.MODEL_ID, LAYERED).queryKey, (old) =>
      old === undefined ? old : { ...old, versions: { ...old.versions, '4071': 'v-later' } },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

/** The operation sent last, once it is sent. */
async function lastSent(sent: OperationRequest[], count = 1) {
  await waitFor(() => {
    expect(sent).toHaveLength(count);
  });
  return sent[count - 1]?.operation;
}

/** Types a text in a number field, as input events tell it; no change event applies it yet. */
const type = (field: HTMLElement, value: string) => {
  fireEvent.input(field, { target: { value } });
};
const enter = (field: HTMLElement, value: string) => {
  type(field, value);
  fireEvent.keyDown(field, { key: 'Enter' });
};

const setFormat = (id: string, formats: Record<string, unknown>) => ({
  type: 'setFormat',
  target: { kind: 'component', id },
  formats,
  expected: versions[id],
});

/** Chooses an item of a chooser's menu: an action, or a setting with a check mark. */
function chooseFromMenu(
  menu: string,
  item: string,
  role: 'menuitem' | 'menuitemcheckbox' = 'menuitem',
) {
  fireEvent.click(screen.getByRole('button', { name: menu }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole(role, { name: item }));
}

describe('the Appearance tab of an object', () => {
  it('shows the sections of an element in Archi’s order, with the values of the object', async () => {
    editingRoutes();
    await openAppearance([client]);
    expect(await screen.findByLabelText('Choose Fill Colour')).toHaveProperty('value', '#ff8080');
    const labels = [...document.querySelectorAll('[role="tabpanel"] span')]
      .map((each) => each.textContent)
      .filter((text) => text.endsWith(':'));
    expect(labels).toEqual([
      'Fill Colour:',
      'Gradient:',
      'Fill Opacity:',
      'Line Colour:',
      'Line Width:',
      'Line Opacity:',
      'Line Style:',
      'Icon Colour:',
      'Text Alignment:',
      'Text Position:',
      'Font:',
      'Font Colour:',
    ]);
    // The line colour derives from the fill colour by default: its swatch is disabled.
    expect(screen.getByLabelText('Choose Line Colour')).toHaveProperty('disabled', true);
    expect(screen.getByText('Derived from fill colour')).toBeTruthy();
    expect(
      within(screen.getByRole('group', { name: 'Text Alignment' }))
        .getByRole('button', { name: 'Centre' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: 'Choose the font' }).textContent).toBe('Segoe UI 9');
  });

  it('applies a fill colour from the picker, and Default as no colour', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    const picker = await screen.findByLabelText<HTMLInputElement>('Choose Fill Colour');
    picker.value = '#123456';
    fireEvent.change(picker);
    expect(await lastSent(sent)).toEqual(setFormat('4071', { fillColor: '#123456' }));
    chooseFromMenu('Fill Colour menu', 'Default');
    expect(await lastSent(sent, 2)).toEqual(setFormat('4071', { fillColor: null }));
  });

  it('applies the gradient, the opacities, the line width and style', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Gradient' }), {
      target: { value: '3' },
    });
    expect(await lastSent(sent)).toEqual(setFormat('4071', { gradient: 3 }));
    const opacity = screen.getByRole('spinbutton', { name: 'Fill Opacity' });
    fireEvent.change(opacity, { target: { value: '120' } });
    fireEvent.keyDown(opacity, { key: 'Enter' });
    expect(await lastSent(sent, 2)).toEqual(setFormat('4071', { alpha: 120 }));
    const lineOpacity = screen.getByRole('spinbutton', { name: 'Line Opacity' });
    fireEvent.change(lineOpacity, { target: { value: '-20' } });
    fireEvent.keyDown(lineOpacity, { key: 'Enter' });
    // A value beyond the bounds takes the nearest one.
    expect(await lastSent(sent, 3)).toEqual(setFormat('4071', { lineAlpha: 0 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Line Width' }), {
      target: { value: '3' },
    });
    expect(await lastSent(sent, 4)).toEqual(setFormat('4071', { lineWidth: 3 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Line Style' }), {
      target: { value: '2' },
    });
    expect(await lastSent(sent, 5)).toEqual(setFormat('4071', { lineStyle: 2 }));
  });

  it('takes whole numbers only, and shows the stored opacity again for another text (#305)', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    const opacity = await screen.findByRole<HTMLInputElement>('spinbutton', {
      name: 'Fill Opacity',
    });
    for (const text of ['1.9', '1e2']) {
      enter(opacity, text);
      expect(opacity.value).toBe('255');
    }
    // The next number that is one is the first that is sent.
    enter(opacity, '100');
    expect(await lastSent(sent)).toEqual(setFormat('4071', { alpha: 100 }));
  });

  it.each([
    { refusal: 'reads the view again', error: recorded.conflictError },
    { refusal: 'reads nothing again', error: recorded.fixedFolderError },
  ])(
    'shows the stored colour and opacity again after a refusal that $refusal (#305)',
    async ({ error }) => {
      const sent: unknown[] = [];
      server.use(
        http.post('*/api/models/:modelId/operations', async ({ request }) => {
          sent.push(await request.json());
          return HttpResponse.json(error, { status: error.statusCode });
        }),
      );
      await openAppearance([client]);
      const picker = await screen.findByLabelText<HTMLInputElement>('Choose Fill Colour');
      const stored = picker.value;
      fireEvent.change(picker, { target: { value: '#123456' } });
      await waitFor(() => {
        expect(sent).toHaveLength(1);
        expect(picker.value).toBe(stored);
      });
      const opacity = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Fill Opacity' });
      for (const count of [2, 3]) {
        // The same number again is an edit again, as it was not stored.
        enter(opacity, '100');
        await waitFor(() => {
          expect(sent).toHaveLength(count);
          expect(opacity.value).toBe('255');
        });
      }
    },
  );

  it('shows another figure of the same concept its own style before the read after an edit (#305)', async () => {
    const sent = editingRoutes();
    const view = styledView();
    // Insurant's figure as a second one of Client, which the panel does not tell apart by its key.
    view.formats = { '4072': { archimateElement: client.id } };
    await openAppearance([client], [{ ...client, component: { viewId: LAYERED, id: '4072' } }]);
    const picker = await screen.findByLabelText<HTMLInputElement>('Choose Font Colour');
    const stored = picker.value;
    view.after = new Promise(() => undefined);
    fireEvent.change(picker, { target: { value: '#123456' } });
    enter(screen.getByRole('spinbutton', { name: 'Fill Opacity' }), '100');
    await lastSent(sent, 2);
    // A number that is typed stays with its object too, which gets it as the field goes (#571).
    type(screen.getByRole('spinbutton', { name: 'Line Opacity' }), '12');
    expect(picker.value).toBe('#123456');
    fireEvent.click(screen.getByRole('button', { name: 'Choose another' }));
    expect(await lastSent(sent, 3)).toMatchObject({
      target: { kind: 'component', id: '4071' },
      formats: { lineAlpha: 12 },
    });
    expect(screen.getByLabelText<HTMLInputElement>('Choose Font Colour').value).toBe(stored);
    for (const name of ['Fill Opacity', 'Line Opacity']) {
      expect(screen.getByRole<HTMLInputElement>('spinbutton', { name }).value).toBe('255');
    }
  });

  it("shows another user's style once it is read, but not over what is being typed or chosen (#305)", async () => {
    const sent = editingRoutes();
    const view = styledView();
    await openAppearance([client]);
    const picker = await screen.findByLabelText<HTMLInputElement>('Choose Fill Colour');
    const opacity = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Fill Opacity' });
    const stored = async (fillColor: string, alpha: number) => {
      view.formats = { '4071': { fillColor, alpha } };
      void queries?.invalidateQueries(viewQuery(fixtures.MODEL_ID, LAYERED));
      // The text beside the swatch is the stored colour.
      await screen.findByText(fillColor);
    };
    await stored('#aabbcc', 100);
    expect(picker.value).toBe('#aabbcc');
    expect(opacity.value).toBe('100');
    type(opacity, '12');
    fireEvent.input(picker, { target: { value: '#00ff00' } });
    await stored('#ddeeff', 200);
    expect(opacity.value).toBe('12');
    expect(picker.value).toBe('#00ff00');
    fireEvent.change(picker);
    expect(await lastSent(sent)).toMatchObject({ formats: { fillColor: '#00ff00' } });
    fireEvent.keyDown(opacity, { key: 'Enter' });
    expect(await lastSent(sent, 2)).toMatchObject({ formats: { alpha: 12 } });
  });

  it('keeps the chosen colour and opacity while the view is read again after the edit (#305)', async () => {
    const sent = editingRoutes();
    const view = styledView();
    await openAppearance([client]);
    const picker = await screen.findByLabelText<HTMLInputElement>('Choose Fill Colour');
    const opacity = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Fill Opacity' });
    view.after = new Promise(() => undefined);
    fireEvent.change(picker, { target: { value: '#123456' } });
    enter(opacity, '100');
    await lastSent(sent, 2);
    await waitFor(() => {
      expect(view.reads).toBeGreaterThan(1);
    });
    expect(picker.value).toBe('#123456');
    expect(opacity.value).toBe('100');
  });

  it('follows the stored opacity again after a number typed back to what it was (#305)', async () => {
    const view = styledView();
    await openAppearance([client]);
    const opacity = await screen.findByRole<HTMLInputElement>('spinbutton', {
      name: 'Fill Opacity',
    });
    // The browser reports no change then, only that the field is left.
    type(opacity, '25');
    type(opacity, '255');
    fireEvent.blur(opacity);
    view.formats = { '4071': { alpha: 100 } };
    void queries?.invalidateQueries(viewQuery(fixtures.MODEL_ID, LAYERED));
    await waitFor(() => {
      expect(opacity.value).toBe('100');
    });
  });

  it('turns the derived line colour off from the line colour’s menu', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    await screen.findByLabelText('Choose Line Colour');
    chooseFromMenu('Line Colour menu', 'Derive from fill colour', 'menuitemcheckbox');
    expect(await lastSent(sent)).toEqual(setFormat('4071', { deriveElementLineColor: false }));
  });

  it('applies the text alignment and position from their toggle buttons', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    fireEvent.click(
      within(await screen.findByRole('group', { name: 'Text Alignment' })).getByRole('button', {
        name: 'Right',
      }),
    );
    expect(await lastSent(sent)).toEqual(setFormat('4071', { textAlignment: 4 }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Text Position' })).getByRole('button', {
        name: 'Bottom',
      }),
    );
    expect(await lastSent(sent, 2)).toEqual(setFormat('4071', { textPosition: 2 }));
  });

  it('sets the font and its colour from the font dialog, the default font as none', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose the font' }));
    const dialog = screen.getByRole('dialog', { name: 'Font' });
    fireEvent.change(within(dialog).getByLabelText('Font:'), { target: { value: 'Arial' } });
    fireEvent.change(within(dialog).getByLabelText('Size:'), { target: { value: '11' } });
    fireEvent.click(within(dialog).getByLabelText('Bold'));
    fireEvent.change(within(dialog).getByLabelText('Colour:'), { target: { value: '#00008b' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(await lastSent(sent)).toEqual(
      setFormat('4071', { font: '1|Arial|11.0|1|', fontColor: '#00008b' }),
    );
    // Segoe UI 9 and black are Archi's defaults, stored as nothing (FontCompoundCommand).
    fireEvent.click(screen.getByRole('button', { name: 'Choose the font' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Font' })).getByRole('button', { name: 'OK' }),
    );
    expect(await lastSent(sent, 2)).toEqual(setFormat('4071', { font: null, fontColor: null }));
  });

  it('applies a typed opacity and the font dialog at the versions shown when they began', async () => {
    const sent = editingRoutes();
    await openAppearance([client]);
    // A typed opacity: a change read meanwhile conflicts rather than being overwritten.
    const opacity = await screen.findByRole('spinbutton', { name: 'Fill Opacity' });
    // Typing (input events): no change event applies the value before Enter.
    fireEvent.input(opacity, { target: { value: '120' } });
    await laterVersionOfClient();
    fireEvent.keyDown(opacity, { key: 'Enter' });
    expect(await lastSent(sent)).toEqual(setFormat('4071', { alpha: 120 }));
    cleanup();
    // The font dialog: the versions when it opened.
    const fonts = editingRoutes();
    await openAppearance([client]);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose the font' }));
    await laterVersionOfClient();
    const dialog = screen.getByRole('dialog', { name: 'Font' });
    fireEvent.change(within(dialog).getByLabelText('Font:'), { target: { value: 'Arial' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(await lastSent(fonts)).toEqual(
      setFormat('4071', { font: '1|Arial|9.0|0|', fontColor: null }),
    );
  });

  it('applies an opacity typed over one that waits at the versions of that one, and another at its own (#573)', async () => {
    const answer = gate();
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        await answer.passed;
        return HttpResponse.json(recorded.renameResult);
      }),
    );
    await openAppearance([client]);
    const fill = await screen.findByRole('spinbutton', { name: 'Fill Opacity' });
    enter(fill, '120');
    await laterVersionOfClient();
    expect(fill).toHaveProperty('value', '120');
    enter(screen.getByRole('spinbutton', { name: 'Line Opacity' }), '90');
    enter(fill, '125');
    answer.open();
    await lastSent(sent, 3);
    expect(sent.map(({ operation }) => operation)).toEqual([
      setFormat('4071', { alpha: 120 }),
      { ...setFormat('4071', { lineAlpha: 90 }), expected: 'v-later' },
      setFormat('4071', { alpha: 125 }),
    ]);
  });

  it('formats every selected object as one compound', async () => {
    const sent = editingRoutes();
    await openAppearance([client, insurant]);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Gradient' }), {
      target: { value: '1' },
    });
    expect(await lastSent(sent)).toEqual({
      type: 'compound',
      operations: [setFormat('4071', { gradient: 1 }), setFormat('4072', { gradient: 1 })],
    });
  });

  it('shows a group’s border, and no icon colour; a mix shows what they share', async () => {
    const sent = editingRoutes();
    await openAppearance([group]);
    expect(await screen.findByRole('combobox', { name: 'Border' })).toHaveProperty('value', '0');
    expect(screen.queryByLabelText('Choose Icon Colour')).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Border' }), { target: { value: '1' } });
    expect(await lastSent(sent)).toEqual(setFormat('4096', { borderType: 1 }));
    cleanup();
    editingRoutes();
    await openAppearance([group, client]);
    await screen.findByLabelText('Choose Fill Colour');
    expect(screen.queryByRole('combobox', { name: 'Border' })).toBeNull();
    expect(screen.queryByLabelText('Choose Icon Colour')).toBeNull();
  });

  it('shows no border for notes and groups together, in either order', async () => {
    // A note in the Layered View beside the group: their borders are sections of their own
    // (NoteBorderTypeSection, GroupBorderTypeSection), with other choices.
    const content = structuredClone(fixtures.views[LAYERED]);
    if (content === undefined) {
      throw new Error('No Layered View');
    }
    (content.view as unknown as { children: Record<string, unknown>[] }).children.push({
      eClass: 'DiagramModelNote',
      id: 'note-1',
      content: 'A note',
      features: [],
      bounds: { eClass: 'Bounds', x: 900, y: 20, width: 185, height: 80 },
    });
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
        HttpResponse.json({ ...content, versions: { ...content.versions, 'note-1': 'v-note' } }),
      ),
    );
    const note: Selected = {
      id: 'note-1',
      kind: 'component',
      type: 'DiagramModelNote',
      label: 'A note',
      component: { viewId: LAYERED, id: 'note-1' },
    };
    editingRoutes();
    await openAppearance([note]);
    // A note alone has the three borders of a note.
    const borders = await screen.findByRole('combobox', { name: 'Border' });
    expect([...(borders as HTMLSelectElement).options].map((option) => option.text)).toEqual([
      'Dog Ear',
      'Rectangle',
      'None',
    ]);
    for (const selection of [
      [note, group],
      [group, note],
    ]) {
      cleanup();
      editingRoutes();
      await openAppearance(selection);
      await screen.findByLabelText('Choose Fill Colour');
      expect(screen.queryByRole('combobox', { name: 'Border' })).toBeNull();
    }
  });
});

describe('the Appearance tab of a connection', () => {
  /** Client's assignment to Insurant in the Layered View. */
  const assignment: Selected = {
    id: '1381',
    kind: 'relationship',
    type: 'AssignmentRelationship',
    label: 'Assignment relation (Client - Insurant)',
    component: { viewId: LAYERED, id: '4140' },
  };

  it('shows the sections of a relationship’s connection in Archi’s order', async () => {
    editingRoutes();
    await openAppearance([assignment]);
    await screen.findByRole('checkbox', { name: 'Show Label' });
    const labels = [...document.querySelectorAll('[role="tabpanel"] span')]
      .map((each) => each.textContent)
      .filter((text) => text.endsWith(':'));
    expect(labels).toEqual([
      'Show Label:',
      'Label Position:',
      'Label Offset:',
      'Line Colour:',
      'Line Width:',
      'Text Alignment:',
      'Font:',
      'Font Colour:',
    ]);
  });

  it('applies the label, its position and offset, and the line', async () => {
    const sent = editingRoutes();
    await openAppearance([assignment]);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Show Label' }));
    expect(await lastSent(sent)).toEqual(setFormat('4140', { nameVisible: false }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Label Offset' }), {
      target: { value: '17' },
    });
    expect(await lastSent(sent, 2)).toEqual(setFormat('4140', { textRelativePosition: 17 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Label Position' }), {
      target: { value: '0' },
    });
    expect(await lastSent(sent, 3)).toEqual(setFormat('4140', { textPosition: 0 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Line Width' }), {
      target: { value: '2' },
    });
    expect(await lastSent(sent, 4)).toEqual(setFormat('4140', { lineWidth: 2 }));
  });

  it('composes the line style and arrows of a plain connection from the shown one', async () => {
    // A note in the Layered View with a plain connection to Client's object, dashed with a filled
    // head arrow.
    const content = structuredClone(fixtures.views[LAYERED]);
    if (content === undefined) {
      throw new Error('No Layered View');
    }
    const view = content.view as unknown as { children: Record<string, unknown>[] };
    view.children.push({
      eClass: 'DiagramModelNote',
      id: 'note-1',
      content: 'A note',
      features: [],
      bounds: { eClass: 'Bounds', x: 900, y: 20, width: 185, height: 80 },
      sourceConnections: [
        {
          eClass: 'DiagramModelConnection',
          id: 'plain-1',
          source: 'note-1',
          target: '4071',
          type: 2 | 1,
          features: [],
          bendpoints: [],
        },
      ],
    });
    const plainVersions = { ...content.versions, 'note-1': 'v-note', 'plain-1': 'v-plain' };
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
        HttpResponse.json({ ...content, versions: plainVersions }),
      ),
    );
    const sent = editingRoutes();
    await openAppearance([
      {
        id: 'plain-1',
        kind: 'component',
        type: 'DiagramModelConnection',
        label: 'Connection',
        component: { viewId: LAYERED, id: 'plain-1' },
      },
    ]);
    expect(await screen.findByRole('combobox', { name: 'Line Style' })).toHaveProperty(
      'value',
      '1',
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Tail Arrow' }), {
      target: { value: '2' },
    });
    // Dashed, a filled head arrow, and now a hollow tail arrow.
    expect(await lastSent(sent)).toEqual({
      type: 'setFormat',
      target: { kind: 'component', id: 'plain-1' },
      formats: { connectionStyle: 2 | 1 | 32 },
      expected: 'v-plain',
    });
  });
});
