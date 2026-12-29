// @vitest-environment happy-dom

// A new object in a view of the classic shell, and one that a Redo makes again, shows after the app-api's
// answer and a read. It is selected then only when the user did not go on since they asked for it (#602,
// `model/wentOn.ts`), for each way in which a view gets new objects. The model tree's own are in
// `create.test.tsx` and `leavingWorkbench.test.tsx`, and the touch shell's in `leaving.test.tsx` and
// `touchConnectDropped.test.tsx`.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CopySnapshot } from '@webarchi/app-api-client';
import { describe, expect, it, onTestFinished } from 'vitest';

import { clearCopy, holdCopy } from '../src/views/clipboard.ts';
import * as fixtures from './fixtures/archisurance.ts';
import {
  canvas,
  click,
  drawNote,
  drop,
  figure,
  FIRST,
  host,
  open,
  openView,
  OUTSIDE,
  point,
  pointIn,
  redo,
  row,
  SECOND,
  select,
  storedAndRead,
  storedUnread,
  THIRD,
  types,
  undo,
  useLayeredView,
} from './layeredView.tsx';
import { notices } from './notices.ts';
import { readsSettled } from './render.tsx';
import { PASTED_NOTE, type StoredView } from './storedView.ts';

useLayeredView();

const tool = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('complementary', { name: 'Palette' })).getByRole('button', { name }),
  );
const labelEditor = () => screen.queryByRole('textbox', { name: 'Label' });
/** The heading of the Properties, and not that of the hints. */
const heading = () =>
  [...document.querySelectorAll('h2')].find((each) => each.closest('article') === null)
    ?.textContent;
const headed = (shows: string | RegExp) =>
  waitFor(() => {
    expect(heading()).toMatch(shows);
  });
const inMenu = async (name: RegExp) => {
  fireEvent.click(await screen.findByRole('menuitem', { name }));
};
/** The objects and the connections that the last edit added, which the view shows by their IDs. */
const added = (stored: StoredView): string[] => {
  const last = stored.sent.at(-1);
  return (last?.type === 'compound' ? last.operations : last === undefined ? [] : [last]).flatMap(
    (each) =>
      each.type === 'paste'
        ? [PASTED_NOTE]
        : each.type === 'addComponents'
          ? each.components.map(({ object }) => String(object.id))
          : [],
  );
};

/** Presses beside every figure of the view. */
const pressBeside = () => {
  for (const type of ['pointerdown', 'pointerup']) {
    point(type, OUTSIDE);
  }
};
const paste = () => {
  fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
};

/** Each way in which a view gets a new object, with the heading of the Properties once it is selected. */
const WAYS: readonly {
  readonly way: string;
  readonly make: () => void | Promise<void>;
  readonly shows: string | RegExp;
  /** Whether its name is edited in place at once, which a Redo does not. */
  readonly named?: boolean;
}[] = [
  { way: 'an object of the palette', make: drawNote, shows: 'Note', named: true },
  {
    way: 'a drop from the model tree',
    make: () => {
      drop('1226', OUTSIDE);
    },
    shows: /\(Business Service\)$/,
  },
  {
    way: 'a connection',
    make: () => {
      tool('Association relation');
      click(FIRST);
      click(SECOND);
    },
    shows: /\(Association relation\)/,
  },
  {
    way: "the Magic Connector's new element",
    make: async () => {
      tool('Magic Connector');
      click(FIRST);
      for (const type of ['pointerdown', 'pointerup']) {
        point(type, { clientX: 620, clientY: 230 });
      }
      await inMenu(/^Associated to\W*$/);
      await inMenu(/^Business\W*$/);
      await inMenu(/^Business Service$/);
    },
    shows: /\(Business Service\)$/,
    named: true,
  },
  {
    way: 'a paste',
    make: paste,
    shows: 'A note',
  },
];

describe('a new object in a view (#602)', () => {
  /** The view with a copy held, over a model that answers every concept, those of the edits among them. */
  async function opened(): Promise<StoredView> {
    const stored = await openView();
    stored.relate('r0', 'elA', 'elB', 'AssociationRelationship');
    onTestFinished(clearCopy);
    const bounds = { eClass: 'Bounds', x: 0, y: 0, width: 80, height: 60 };
    holdCopy({
      model: fixtures.MODEL_ID,
      viewClass: 'ArchimateDiagramModel',
      objects: [{ eClass: 'DiagramModelNote', id: 'copied', content: 'A note', bounds }],
      connections: [],
      concepts: [],
      profiles: [],
    } satisfies CopySnapshot);
    await open('Business');
    await waitFor(() => {
      expect(row('Actors')).toBeTruthy();
    });
    await select(THIRD);
    return stored;
  }
  /** Goes on to a folder of the model tree, and types in its name. */
  async function goOn(): Promise<HTMLInputElement> {
    fireEvent.click(row('Actors'));
    await screen.findByRole('heading', { name: 'Actors' });
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    field.focus();
    fireEvent.input(field, { target: { value: 'Half a na' } });
    return field;
  }
  /** Asks for the Delete of an object of the folder Actors, whose question waits then. */
  async function deleteInTree(name: string) {
    await open('Actors');
    await waitFor(() => {
      expect(row(name)).toBeTruthy();
    });
    fireEvent.click(row(name));
    fireEvent.keyDown(row(name), { key: 'Delete', code: 'Delete' });
    await screen.findByRole('dialog', { name: 'Delete' });
  }
  const stays = (field: HTMLInputElement) => {
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Half a na');
    expect(labelEditor()).toBeNull();
    expect(notices()).toEqual([]);
  };

  it.each(WAYS)('of $way leaves what the user went on to, also after a Redo', async (each) => {
    const stored = await opened();
    const onScreen = await storedUnread(stored, each.make);
    const ids = added(stored);
    expect(ids).not.toEqual([]);
    const field = await goOn();
    onScreen.open();
    await waitFor(() => {
      expect(ids.filter((id) => figure(id) === null)).toEqual([]);
    });
    await readsSettled();
    stays(field);
    fireEvent.input(field, { target: { value: 'Actors' } });
    fireEvent.blur(field);
    await storedAndRead(stored, undo);
    expect(ids.filter((id) => figure(id) !== null)).toEqual([]);

    const again = await storedUnread(stored, redo);
    const next = await goOn();
    again.open();
    await readsSettled();
    expect(ids.filter((id) => figure(id) === null)).toEqual([]);
    stays(next);
  });

  it.each(WAYS)('of $way is selected when they did not, also after a Redo', async (each) => {
    const stored = await opened();
    await storedAndRead(stored, each.make);
    await headed(each.shows);
    expect(labelEditor() !== null).toBe(each.named === true);
    if (each.named === true) {
      fireEvent.keyDown(labelEditor() ?? document.body, { key: 'Escape' });
    }
    await storedAndRead(stored, undo);
    expect(heading()).not.toMatch(each.shows);
    await storedAndRead(stored, redo);
    await headed(each.shows);
    expect(labelEditor()).toBeNull();
  });

  it.each(WAYS.filter(({ way }) => /^a (drop|connection)/.test(way)))(
    'of $way is left alone from the gesture on, also while that reads the relationships',
    async (each) => {
      const stored = await opened();
      const relations = stored.holdRelations();
      await each.make();
      const field = await goOn();
      expect(stored.sent).toEqual([]);
      relations.open();
      await waitFor(() => {
        expect(stored.statuses).toEqual([200]);
      });
      await readsSettled();
      expect(added(stored).filter((id) => figure(id) === null)).toEqual([]);
      stays(field);
    },
  );

  it('is selected all the same when the tree first selects an item by itself, after a Delete', async () => {
    const stored = await opened();
    await deleteInTree('Client');
    const deleted = stored.holdAnswer('delete');
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(stored.sent.at(-1)?.type).toBe('delete');
    });
    drawNote();
    deleted.open();
    await headed('Note');
    expect(labelEditor()).not.toBeNull();
  });

  it('leaves the tree alone too, which selects nothing after a Delete once the user went on', async () => {
    const stored = await opened();
    await deleteInTree('Client');
    const deleted = stored.holdAnswer('delete');
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(stored.sent.at(-1)?.type).toBe('delete');
    });
    const field = await goOn();
    deleted.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    await readsSettled();
    stays(field);
  });

  it('is the last one asked for of two that wait, and the first is not edited in place', async () => {
    const stored = await opened();
    const onScreen = await storedUnread(stored, drawNote);
    fireEvent.keyDown(host(), { key: 'v', ctrlKey: true });
    onScreen.open();
    await headed('A note');
    expect(types(stored)).toEqual(['addComponents', 'paste']);
    expect(labelEditor()).toBeNull();
  });

  it('is not selected in place of an edit in place that the user began meanwhile', async () => {
    const stored = await opened();
    const onScreen = await storedUnread(stored, drawNote);
    const before = heading();
    fireEvent.keyDown(host(), { key: 'F2' });
    const editor = labelEditor();
    const { value } = editor as HTMLTextAreaElement;
    expect(value).not.toBe('');
    onScreen.open();
    await readsSettled();
    expect(added(stored).filter((id) => figure(id) === null)).toEqual([]);
    expect(heading()).toBe(before);
    expect(labelEditor()).toBe(editor);
    expect(editor).toHaveProperty('value', value);
    expect(document.activeElement).toBe(editor);
    expect(notices()).toEqual([]);
  });

  it('is not selected in place of the view that a press beside every figure shows', async () => {
    const stored = await opened();
    const onScreen = await storedUnread(stored, drawNote);
    pressBeside();
    await headed('Layered View');
    onScreen.open();
    await readsSettled();
    expect(heading()).toBe('Layered View');
    expect(labelEditor()).toBeNull();
  });

  // Nothing else shows after such a press, so the user did not go on (#623).
  it('is selected when the press for it brought the linked view to the front', async () => {
    const stored = await opened();
    fireEvent.click(screen.getByRole('button', { name: 'Link to Editor' }));
    tool('Note');
    fireEvent.click(row('Actors'));
    row('Actors').focus();
    await screen.findByRole('heading', { name: 'Actors' });
    // The press is over before the view is told of as the one in front.
    await storedAndRead(stored, pressBeside);
    await headed('Note');
    expect(labelEditor()).not.toBeNull();
  });

  it('is selected after a press on what the view has selected already', async () => {
    const stored = await opened();
    const onScreen = await storedUnread(stored, paste);
    click(THIRD);
    onScreen.open();
    await headed('A note');
  });

  it('is selected after a press beside every figure when the tree had the view itself', async () => {
    const stored = await opened();
    pressBeside();
    fireEvent.click(row('Layered View'));
    await headed('Layered View');
    const onScreen = await storedUnread(stored, paste);
    pressBeside();
    onScreen.open();
    await headed('A note');
  });

  it('leaves the colour that an open picker moved to, and an open dialog', async () => {
    const stored = await opened();
    fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
    const onScreen = await storedUnread(stored, drawNote);
    const before = heading();
    const picker = await screen.findByLabelText<HTMLInputElement>('Choose Fill Colour');
    picker.focus();
    fireEvent.click(picker);
    picker.value = '#123456';
    fireEvent(picker, new Event('input', { bubbles: true }));
    onScreen.open();
    await readsSettled();
    expect(heading()).toBe(before);
    expect(picker.isConnected).toBe(true);
    fireEvent(picker, new Event('change', { bubbles: true }));

    const next = await storedUnread(stored, drawNote);
    fireEvent.click(screen.getByRole('button', { name: 'Choose the font' }));
    const dialog = await screen.findByRole('dialog', { name: /Font/ });
    fireEvent.click(within(dialog).getAllByRole('checkbox')[0] ?? dialog);
    next.open();
    await readsSettled();
    expect(heading()).toBe(before);
    expect(dialog.isConnected).toBe(true);
    expect(notices()).toEqual([]);
  });

  it('is not selected in place of a name in the model tree that the user began to edit meanwhile', async () => {
    const stored = await opened();
    await open('Actors');
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    const onScreen = await storedUnread(stored, drawNote);
    fireEvent.keyDown(row('Client'), { key: 'F2' });
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'New name' });
    onScreen.open();
    await readsSettled();
    expect(added(stored).filter((id) => figure(id) === null)).toEqual([]);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Client');
    expect(labelEditor()).toBeNull();
    expect(types(stored)).toEqual(['addComponents']);
  });

  it('is not selected under a menu that is open on what is selected still', async () => {
    const stored = await opened();
    const onScreen = await storedUnread(stored, drawNote);
    fireEvent.contextMenu(canvas() ?? host(), pointIn(THIRD));
    const menu = await screen.findByRole('menu', { name: 'View menu' });
    const before = heading();
    onScreen.open();
    await readsSettled();
    expect(added(stored).filter((id) => figure(id) === null)).toEqual([]);
    expect(heading()).toBe(before);
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Delete from View/ }));
    await waitFor(() => {
      expect(stored.statuses).toEqual([200, 200]);
    });
    expect(figure(THIRD)).toBeNull();
    expect(added(stored)).toEqual([]);
  });

  it.each([
    { what: 'a note', make: drawNote },
    { what: 'a paste', make: paste },
  ])('of $what is left alone from the Redo on, and not from its answer', async (each) => {
    const stored = await opened();
    await storedAndRead(stored, each.make);
    await storedAndRead(stored, undo);
    const answer = stored.holdAnswer('restore');
    act(redo);
    await waitFor(() => {
      expect(stored.sent.at(-1)?.type).toBe('restore');
    });
    const field = await goOn();
    answer.open();
    await waitFor(() => {
      expect(stored.statuses).toHaveLength(3);
    });
    await readsSettled();
    stays(field);
  });
});
