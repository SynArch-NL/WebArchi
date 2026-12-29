// @vitest-environment happy-dom

// What is typed in the Properties while the selection changes by itself (#571), in the whole classic
// shell: another tab deletes what is selected, the linked tree follows, an object gets its new ID, or a
// new one is selected as it shows, which it is only when the user chose nothing since (#602; the new
// objects of a view are in `newObjects.test.tsx`). None of it is a choice of the user, whose next press is
// one again. What is given up is told in a notice.
// The rule itself is held by leaving.test.tsx.

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import {
  click,
  drawNote,
  FIRST,
  figure,
  host,
  open,
  openView,
  pointIn,
  point,
  row,
  SECOND,
  select,
  storedAndRead,
  storedUnread,
  tellChange,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { gate } from './gate.ts';
import { dropped, notices } from './notices.ts';
import * as recorded from './fixtures/operations.ts';
import { readsSettled, renderWithProviders, server } from './render.tsx';
import { answerNewId, giveNewId, Repair } from './repairId.tsx';
import type { StoredView } from './storedView.ts';

useLayeredView();
beforeEach(() => {
  // The services of the figures, which the fixtures do not hold.
  server.use(
    http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) =>
      HttpResponse.json({ ...fixtures.concepts['1337'], id: params.conceptId }),
    ),
  );
});

/** Another tab takes an object out of the view, which reads itself again. */
async function takenOut(stored: StoredView, id: string) {
  stored.byAnother.remove(id);
  act(() => {
    tellChange('deleteComponents');
  });
  await waitFor(() => {
    expect(figure(id)).toBeNull();
  });
  await readsSettled();
}
/** Another tab deletes a concept, which its folder of the model tree reads. */
function deletedInTree(deleted: string) {
  const [folderId = '', folder] =
    Object.entries(fixtures.folders).find(([, { items }]) =>
      items.some(({ label }) => label === deleted),
    ) ?? [];
  const items = folder?.items.filter(({ label }) => label !== deleted);
  server.use(
    http.get(`*/api/models/:modelId/tree/${folderId}`, () =>
      HttpResponse.json({ ...folder, items }),
    ),
  );
  act(() => {
    tellChange('delete');
  });
}
const type = (field: HTMLElement, value: string) => {
  field.focus();
  fireEvent.input(field, { target: { value } });
};
/** The folder of the actors open in the model tree. */
async function openActors() {
  await open('Business');
  await open('Actors');
  await waitFor(() => {
    expect(row('Client')).toBeTruthy();
  });
}
const link = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Link to Editor' }));
};
/** The figure of Client in the view. */
const CLIENTS = '4071';
/** Presses the figure of Client, which the linked tree follows. */
const followed = async (linked = true) => {
  click(CLIENTS);
  if (linked) {
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
  }
  await readsSettled();
};
const singles = (stored: StoredView) =>
  stored.sent.flatMap((each): readonly Operation[] =>
    each.type === 'compound' ? each.operations : [each],
  );

describe('what is typed in the Properties while another tab deletes what is selected (#571)', () => {
  it('stays with its focus for the figures that are left in the view, and applies to those', async () => {
    const stored = await openView();
    await select(FIRST);
    for (const event of ['pointerdown', 'pointerup']) {
      point(event, { ...pointIn(SECOND), shiftKey: true });
    }
    await screen.findByRole('heading', { name: '(Multiple Selection)' });
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    const field = await screen.findByRole<HTMLInputElement>('spinbutton', { name: 'Fill Opacity' });
    type(field, '1');
    await takenOut(stored, SECOND);
    expect(screen.queryByRole('heading', { name: '(Multiple Selection)' })).toBeNull();
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('1');
    expect(stored.sent).toEqual([]);

    type(field, '100');
    act(() => {
      click(THIRD);
    });
    expect(field.isConnected).toBe(false);
    await waitFor(() => {
      expect(stored.sent).toHaveLength(1);
    });
    await readsSettled();
    expect(singles(stored)).toMatchObject([
      { type: 'setFormat', target: { id: FIRST }, formats: { alpha: 100 } },
    ]);
  });

  it('is given up when the only figure leaves the view, which is then shown in its place', async () => {
    const stored = await openView();
    await select(FIRST);
    const field = await screen.findByRole('textbox', { name: 'Name:' });
    type(field, 'Half a na');
    await takenOut(stored, FIRST);
    await screen.findByRole('heading', { name: 'Layered View' });
    expect(field.isConnected).toBe(false);
    act(() => {
      click(THIRD);
    });
    await readsSettled();
    expect(stored.sent).toEqual([]);
    expect(notices()).toEqual([dropped('Name "Half a na"')]);
  });

  it.each([
    ['a name in the Properties', undefined],
    ['the label in the view', 'Label'],
  ])(
    'stays when the linked tree selects what the user selected in the view: %s',
    async (_what, label) => {
      const stored = await openView();
      await open('Business');
      await open('Actors');
      await waitFor(() => {
        expect(row('Client')).toBeTruthy();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Link to Editor' }));
      const path = gate();
      server.use(
        http.get('*/api/models/:modelId/tree-path/:id', async ({ params }) => {
          await path.passed;
          return HttpResponse.json(fixtures.treePaths[String(params.id)]);
        }),
      );
      click('4071');
      await screen.findByRole('heading', { name: /^Client/ });
      if (label !== undefined) {
        fireEvent.keyDown(host(), { key: 'F2' });
      }
      const field = await screen.findByRole<HTMLInputElement>('textbox', {
        name: label ?? 'Name:',
      });
      type(field, 'Half a na');
      path.open();
      await waitFor(() => {
        expect(row('Client').getAttribute('aria-selected')).toBe('true');
      });
      await readsSettled();
      expect(field.isConnected).toBe(true);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('Half a na');
      expect(stored.sent).toEqual([]);
    },
  );

  it('stays with its focus for the concepts that are left in the model tree', async () => {
    const stored = await openView();
    await open('Business');
    await open('Actors');
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    fireEvent.click(row('Customer'), { ctrlKey: true });
    await screen.findByRole('heading', { name: '(Multiple Selection)' });
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    type(field, 'Half a na');
    deletedInTree('Customer');
    await screen.findByRole('heading', { name: /^Client/ });
    await readsSettled();
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Half a na');
    expect(stored.sent).toEqual([]);
  });
});

describe('what is typed in the Properties while the selection changes by itself (#571)', () => {
  const HALF = 'Half a na';
  const TOLD = [dropped(`Name "${HALF}"`)];
  /** Types in the field of the name, once the panel is that of what is selected now. */
  async function typeName(text = HALF, read = readsSettled) {
    await read();
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    type(field, text);
    return field;
  }
  const goesOn = (field: HTMLInputElement) => {
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe(HALF);
  };
  const renames = (stored: StoredView) => singles(stored).filter(({ type }) => type === 'rename');
  it.each([
    {
      by: 'a click',
      goes: () => {
        fireEvent.click(row('Customer'));
      },
    },
    {
      by: 'a key',
      // Without the focus, whose move to the tree would leave the field before the key does.
      goes: () => {
        fireEvent.keyDown(row('Client'), { key: 'ArrowDown', code: 'ArrowDown' });
        fireEvent.keyUp(row('Client'), { key: 'ArrowDown', code: 'ArrowDown' });
      },
    },
  ])('applies at $by in the tree, after that followed the view by itself', async ({ goes }) => {
    const stored = await openView();
    await openActors();
    link();
    click('4071');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    await readsSettled();
    const field = await typeName('Payer');
    goes();
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await readsSettled();
    expect(renames(stored)).toMatchObject([{ name: 'Payer', target: { id: '1337' } }]);
  });

  it('is given up when the folder takes the place of the concept that another tab deleted', async () => {
    const stored = await openView();
    await openActors();
    fireEvent.click(row('Client'));
    const field = await typeName();
    deletedInTree('Client');
    await waitFor(() => {
      expect(row('Actors').getAttribute('aria-selected')).toBe('true');
    });
    await readsSettled();
    expect(field.isConnected).toBe(false);
    expect(stored.sent).toEqual([]);
    expect(notices()).toEqual(TOLD);
  });

  it.each([
    { left: 'another figure', figures: FIRST, linked: false },
    { left: 'its own figure', figures: CLIENTS, linked: false },
    { left: 'its own figure, selected with it by the link,', figures: CLIENTS, linked: true },
  ])('stays for the concept of the tree when $left leaves the view (#623)', async (each) => {
    const stored = await openView();
    await openActors();
    if (each.linked) {
      link();
    } else {
      await select(each.figures);
    }
    fireEvent.click(row('Client'));
    const field = await typeName();
    await takenOut(stored, each.figures);
    goesOn(field);
    expect(row('Client').getAttribute('aria-selected')).toBe('true');
    expect(stored.sent).toEqual([]);
    expect(notices()).toEqual([]);

    fireEvent.click(row('Customer'));
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await readsSettled();
    expect(renames(stored)).toMatchObject([{ name: HALF, target: { id: '1337' } }]);
    expect(notices()).not.toEqual(expect.arrayContaining(TOLD));
  });

  it.each([{ linked: false }, { linked: true }])(
    'is given up when the figure of its concept leaves the view that it was selected in (linked: $linked, #623)',
    async ({ linked }) => {
      const stored = await openView();
      await openActors();
      if (linked) {
        link();
      }
      await followed(linked);
      const field = await typeName();
      await takenOut(stored, CLIENTS);
      await screen.findByRole('heading', { name: 'Layered View' });
      expect(field.isConnected).toBe(false);
      expect(stored.sent).toEqual([]);
      expect(notices()).toEqual(TOLD);
    },
  );

  it('stays for the figure of the view when the concept that was selected in the tree goes (#623)', async () => {
    const stored = await openView();
    await openActors();
    fireEvent.click(row('Client'));
    await select(FIRST);
    const field = await typeName();
    deletedInTree('Client');
    await waitFor(() => {
      expect(() => row('Client')).toThrow();
    });
    await readsSettled();
    goesOn(field);
    expect(stored.sent).toEqual([]);
    expect(notices()).toEqual([]);

    act(() => {
      click(THIRD);
    });
    await readsSettled();
    expect(renames(stored)).toMatchObject([{ name: HALF, target: { id: '1226' } }]);
    expect(notices()).not.toEqual(expect.arrayContaining(TOLD));
  });

  it('stays when the view reads what an Undo brought back, after another took an object away', async () => {
    const stored = await openView();
    await storedAndRead(stored, drawNote);
    const [made] = stored.sent;
    const note = made?.type === 'addComponents' ? String(made.components[0]?.object.id) : '';
    await storedAndRead(stored, () => {
      click('4071');
      fireEvent.keyDown(host(), { key: 'Delete' });
    });
    const onScreen = await storedUnread(stored, undo);
    click(SECOND);
    for (const id of [note, '4071']) {
      point('pointerdown', { ...pointIn(id), shiftKey: true });
      point('pointerup', { ...pointIn(id), shiftKey: true });
    }
    undo();
    await waitFor(() => {
      expect(figure(note)).toBeNull();
      expect(stored.statuses).toHaveLength(4);
    });
    // The one that is back is not known by its element yet, so only the formats are of both.
    await screen.findByRole('heading', { name: '(Multiple Selection)' });
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    const field = await screen.findByRole<HTMLInputElement>('spinbutton', { name: 'Fill Opacity' });
    type(field, '1');
    onScreen.open();
    await readsSettled();
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('1');
    expect(stored.sent).toHaveLength(4);
  });

  it('stays when the linked tree has read where the view is that came to the front before (#602)', async () => {
    const stored = await openView();
    await openActors();
    link();
    const path = gate();
    let asked = false;
    server.use(
      http.get('*/api/models/:modelId/tree-path/4056', async () => {
        asked = true;
        await path.passed;
        return HttpResponse.json({ id: '4056', kind: 'view', path: ['e64e9b49'] });
      }),
    );
    row('Client').focus();
    await open('Layered View');
    await waitFor(() => {
      expect(asked).toBe(true);
    });
    fireEvent.click(row('Client'));
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    type(field, HALF);
    path.open();
    await readsSettled();
    goesOn(field);
    expect(row('Layered View').getAttribute('aria-selected')).toBe('false');
    expect(stored.sent).toEqual([]);
    expect(notices()).toEqual([]);
  });

  it('stays when one of the concepts selected gets its new ID', async () => {
    const stored = await openView();
    const customer = Object.values(fixtures.folders)
      .flatMap(({ items }) => items)
      .find(({ label }) => label === 'Customer');
    renderWithProviders(<Repair kind="concept" id={customer?.id ?? ''} />);
    const newId = answerNewId();
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.click(row('Customer'), { ctrlKey: true });
    const field = await typeName();
    giveNewId();
    await waitFor(() => {
      expect(newId.id()).not.toBe('');
    });
    await readsSettled();
    goesOn(field);
    expect(stored.sent).toEqual([]);
  });

  it('is given up when a view with its new ID selects again what was selected in it', async () => {
    const stored = await openView();
    await openActors();
    renderWithProviders(<Repair kind="view" id="4056" />);
    const newId = answerNewId();
    const read = fixtures.views['4056'];
    const again = gate();
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', async ({ params }) => {
        if (params.viewId === '4056') {
          return undefined;
        }
        await again.passed;
        return HttpResponse.json({ ...read, view: { ...read?.view, id: params.viewId } });
      }),
    );
    await select('4071');
    giveNewId();
    await waitFor(() => {
      expect(newId.id()).not.toBe('');
      expect(document.querySelector('[data-view="4056"]')).toBeNull();
    });
    fireEvent.click(row('Customer'));
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    type(field, HALF);
    again.open();
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await readsSettled();
    expect(stored.sent).toEqual([]);
    expect(notices()).toEqual(TOLD);
  });

  it('stays when a new object shows that was asked for before it was typed (#602)', async () => {
    const stored = await openView();
    await select(FIRST);
    const onScreen = await storedUnread(stored, drawNote);
    const field = await typeName(HALF, async () => {
      await screen.findByRole('heading', { name: /^Client/ });
    });
    onScreen.open();
    await readsSettled();
    goesOn(field);
    expect(singles(stored).map((each) => each.type)).toEqual(['addComponents']);
    expect(notices()).toEqual([]);
  });

  it.each([
    { then: 'nothing else', on: undefined, typed: true },
    { then: 'a press on another', on: 'Customer', typed: true },
    // The same item again is a choice too.
    { then: 'a press on the original', on: 'Client', typed: true },
    { then: 'a press on the original alone', on: 'Client', typed: false },
  ])('stays when a copy is stored after $then (typed: $typed, #602)', async ({ on, typed }) => {
    await openView();
    await openActors();
    const stored = gate();
    const sent: Operation[] = [];
    const actors = Object.values(fixtures.folders).find(({ folder }) => folder.text === 'Actors');
    const client = actors?.items.find(({ label }) => label === 'Client');
    let copy: string | undefined;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation } = (await request.json()) as { operation: Operation };
        sent.push(operation);
        await stored.passed;
        copy = operation.type === 'duplicate' ? operation.targets[0]?.id : copy;
        return HttpResponse.json({ ...recorded.renameResult, versions: [], inverse: operation });
      }),
      http.get(`*/api/models/:modelId/tree/${actors?.folder.id ?? ''}`, () => {
        const copies = copy === undefined ? [] : [{ ...client, id: copy, label: 'A copy' }];
        return HttpResponse.json({
          ...actors,
          items: [...(actors?.items ?? []), ...copies.map((each) => ({ ...each, text: 'A copy' }))],
        });
      }),
    );
    fireEvent.click(row('Client'));
    await readsSettled();
    fireEvent.keyDown(row('Client'), { key: 'd', code: 'KeyD', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    if (on !== undefined) {
      fireEvent.click(row(on));
    }
    const field = typed ? await typeName() : undefined;
    stored.open();
    await waitFor(() => {
      expect(row('A copy').getAttribute('aria-selected')).toBe('false');
    });
    await readsSettled();
    expect(row('A copy').getAttribute('aria-selected')).toBe('false');
    expect(sent.map(({ type }) => type)).toEqual(['duplicate']);
    if (field !== undefined) {
      goesOn(field);
    }
    expect(notices()).toEqual([]);
  });

  it.each([
    { tab: 'Main', name: 'Name:', text: HALF },
    { tab: 'Appearance', name: 'Fill Opacity', text: '100' },
    { tab: 'Appearance', name: 'Choose Fill Colour', text: '#123456' },
  ])('stays in $name once the user may only read, until the next press', async (each) => {
    const stored = await openView();
    await select(FIRST);
    fireEvent.click(await screen.findByRole('tab', { name: each.tab }));
    const field = await screen.findByLabelText<HTMLInputElement>(each.name);
    // Without the focus, which Chromium takes from a field that is disabled, without a blur.
    fireEvent.input(field, { target: { value: each.text } });
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
      ),
    );
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('access', {});
    });
    await waitFor(() => {
      expect(field.closest('fieldset')?.disabled).toBe(true);
    });
    // It reports a change of that field, though.
    act(() => {
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(field.value).toBe(each.text);
    expect(notices()).toEqual([]);
    act(() => {
      click(THIRD);
    });
    await readsSettled();
    expect(stored.sent).toEqual([]);
    const label = each.name.replace(/^Choose |:$/g, '');
    expect(notices()).toEqual([dropped(`${label} "${each.text}"`)]);
  });
});

describe('what the workbench has selected once what a view or the tree had selected is gone (#623)', () => {
  /** The concepts that the dry run of a delete names, for which the question comes. */
  function deletesAsked() {
    const asked: Operation[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const { operation, dryRun } = (await request.clone().json()) as OperationRequest;
        if (dryRun === true) {
          asked.push(operation);
        }
        // The stored view answers it.
        return undefined;
      }),
    );
    return asked;
  }
  const press = async (key: string, shiftKey = false) => {
    act(() => {
      fireEvent.keyDown(host(), { key, shiftKey });
    });
    await readsSettled();
  };
  const HANDLES = 8;
  const handles = () => host().querySelectorAll('[data-handle]').length;
  const heading = (name: string | RegExp) => screen.findByRole('heading', { name });

  it.each([
    { by: 'the view, which the linked tree followed', linked: true, tree: false },
    { by: 'the tree, which the linked view followed', linked: true, tree: true },
    { by: 'the view, and its concept by the tree then', linked: false, tree: true },
  ])('Delete from Model takes nothing after Delete from View: by $by', async ({ linked, tree }) => {
    const stored = await openView();
    await openActors();
    const asked = deletesAsked();
    if (linked) {
      link();
    }
    if (!linked || !tree) {
      await followed(linked);
    }
    if (tree) {
      fireEvent.click(row('Client'));
      await readsSettled();
    }
    expect(handles()).toBe(HANDLES);
    await press('Delete');
    expect(types(stored)).toEqual(['delete']);
    expect(handles()).toBe(0);
    await press('Delete', true);
    expect(asked).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Delete from Model in a view takes the concept of the view, and not that of the tree', async () => {
    await openView();
    await openActors();
    const asked = deletesAsked();
    await select(FIRST);
    fireEvent.click(row('Client'));
    await readsSettled();
    await press('Delete', true);
    await screen.findByRole('dialog');
    expect(asked).toMatchObject([{ targets: [{ target: { kind: 'concept', id: '1226' } }] }]);
  });

  it('the figure stays selected with its own properties when the linked tree follows it', async () => {
    await openView();
    await openActors();
    link();
    await followed();
    expect(await screen.findByRole('tab', { name: 'Appearance' })).toBeTruthy();
    point('pointerdown', { ...pointIn(FIRST), shiftKey: true });
    point('pointerup', { ...pointIn(FIRST), shiftKey: true });
    await readsSettled();
    await heading('(Multiple Selection)');
    expect(row('Client').getAttribute('aria-selected')).toBe('true');
  });

  it('is the view, and not the folder, when another tab deletes the concept of the figure', async () => {
    const stored = await openView();
    await openActors();
    link();
    await followed();
    deletedInTree('Client');
    await waitFor(() => {
      expect(row('Actors').getAttribute('aria-selected')).toBe('true');
    });
    await readsSettled();
    await heading(/^Client/);
    await takenOut(stored, CLIENTS);
    await heading('Layered View');
  });

  it('is the view when another tab deletes the concept in a folder that is closed again', async () => {
    const stored = await openView();
    await openActors();
    link();
    await followed();
    fireEvent.doubleClick(row('Actors'));
    await waitFor(() => {
      expect(() => row('Client')).toThrow();
    });
    server.use(
      http.get(
        '*/api/models/:modelId/concepts/1337',
        () => new HttpResponse(null, { status: 404 }),
      ),
    );
    await takenOut(stored, CLIENTS);
    await heading('Layered View');
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });

  it('is in the linked view what the tree selects, once Undo brought its figure back', async () => {
    const stored = await openView();
    await openActors();
    link();
    await followed();
    await press('Delete');
    await storedAndRead(stored, undo);
    expect(figure(CLIENTS)).not.toBeNull();
    expect(handles()).toBe(0);
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(handles()).toBe(HANDLES);
    });
  });

  it('is the folder when what goes was selected in the filtered tree too', async () => {
    await openView();
    await openActors();
    fireEvent.click(row('Customer'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'customer' } });
    // The whole tree stays behind the filtered one.
    const [, filtered] = await waitFor(() => {
      const trees = document.querySelectorAll('[role="tree"]');
      expect(trees).toHaveLength(2);
      return trees;
    });
    fireEvent.click(filtered?.querySelector('[title="Customer"]') ?? document.body);
    await readsSettled();
    server.use(
      http.get('*/api/models/:modelId/concepts/521', () => new HttpResponse(null, { status: 404 })),
    );
    deletedInTree('Customer');
    await heading('Actors');
    await readsSettled();
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });
});

describe('what is typed in the Properties when another panel comes in front of them (#571, #573)', () => {
  const tabOf = (title: string) =>
    [...document.querySelectorAll<HTMLElement>('.dv-default-tab')].find(
      (each) => each.textContent === title,
    ) ?? document.body;
  /** Shows the Validator, a tab of the Properties' area, by its key: no press leaves the field first. */
  const validatorInFront = async (field: HTMLElement) => {
    fireEvent.keyDown(field, { code: 'Digit8', ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(field.isConnected).toBe(false);
    });
    await readsSettled();
  };

  it('is there still when they come back, and applies once at a press on another object', async () => {
    const stored = await openView();
    await select(FIRST);
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    const field = await screen.findByRole<HTMLInputElement>('spinbutton', { name: 'Fill Opacity' });
    type(field, '100');
    await validatorInFront(field);
    fireEvent.pointerDown(tabOf('Properties'));
    fireEvent.mouseDown(tabOf('Properties'));
    fireEvent.click(tabOf('Properties'));
    await waitFor(() => {
      expect(field.isConnected).toBe(true);
    });
    expect(field.value).toBe('100');
    expect(stored.sent).toEqual([]);

    // Behind the other tab again, the press on another object applies it, although nobody sees the field.
    await validatorInFront(field);
    act(() => {
      click(THIRD);
    });
    await waitFor(() => {
      expect(stored.sent).toHaveLength(1);
    });
    await readsSettled();
    expect(singles(stored)).toMatchObject([
      { type: 'setFormat', target: { id: FIRST }, formats: { alpha: 100 } },
    ]);
  });
});
