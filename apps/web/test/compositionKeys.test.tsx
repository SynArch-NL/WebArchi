// @vitest-environment happy-dom

// The keys of an input method's composition (#621), which `compositionKeys.ts` keeps from the page as
// `main.tsx` starts it, and `setup.ts` every test: one place of each kind in which a user types and
// Enter, Escape, Tab, or an arrow does something, of both shells. The key of a composition leaves the
// place as it is, in what it shows, the text typed, and the focus, and calls nothing. The same key
// without a composition does something there, so that the test sees a place that stops answering it.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FindReplaceDialog } from '../src/dialog/FindReplaceDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { PropertiesManager } from '../src/dialog/PropertiesManager.tsx';
import { closeFindReplace, openFindReplace } from '../src/model/findReplace.ts';
import { ModelSearch } from '../src/touch/ModelSearch.tsx';
import { NewView } from '../src/touch/NewView.tsx';
import { TextArea, TextInput } from '../src/touch/ObjectFields.tsx';
import { LabelEditor } from '../src/views/LabelEditor.tsx';
import { PropertiesTab } from '../src/workbench/properties/PropertiesTab.tsx';
import { TextField } from '../src/workbench/properties/sections.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { SearchBar } from '../src/workbench/tree/SearchBar.tsx';
import { QuickAdd } from '../src/workbench/views/QuickAdd.tsx';
import { NO_FILTER } from '@webarchi/editing';
import { useWorkbench, WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renameResult } from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const CLIENT = '1337';
const FONT = { name: 'Arial', height: 9, bold: false, italic: false, colour: '#000000' };

useLayoutHeight(2000);
useFixtureServer();
beforeEach(() => {
  server.use(
    http.get('*/api/models/:modelId/property-key-usage', () =>
      HttpResponse.json({ items: [{ key: 'owner', count: 1 }] }),
    ),
    http.get('*/api/models/:modelId/concepts/:conceptId', () =>
      HttpResponse.json({
        ...fixtures.concepts[CLIENT],
        properties: [{ key: 'owner', value: 'Ann' }],
      }),
    ),
    http.get('*/api/models/:modelId/property-values', () => HttpResponse.json({ values: [] })),
    http.post('*/api/models/:modelId/operations', () => HttpResponse.json(renameResult)),
  );
});
afterEach(async () => {
  await readsSettled();
  act(closeFindReplace);
  cleanup();
});

/** What a place did, by the names that it calls it. */
const did = vi.fn<(what: string) => void>();
const does = (what: string) => () => {
  did(what);
};
beforeEach(() => {
  did.mockClear();
});

const show = (element: ReactElement) =>
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={MODEL}>
      {element}
    </WorkbenchProvider>,
  );

const textbox = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });

/** The Properties tab of a concept with one property. */
function PropertiesOfClient() {
  const { select } = useWorkbench();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          select([{ id: CLIENT, kind: 'element', type: 'BusinessActor', label: 'Client' }]);
        }}
      >
        Choose
      </button>
      <PropertiesTab />
    </>
  );
}

const ENTER = { key: 'Enter' };
const ESCAPE = { key: 'Escape' };

/** The places by name: the keys that each answers, and its field, once it shows. */
const PLACES: Record<
  string,
  {
    readonly keys: readonly { readonly key: string; readonly ctrlKey?: boolean }[];
    readonly text?: string;
    readonly field: () => HTMLElement | Promise<HTMLElement>;
  }
> = {
  'a name in the model tree': {
    keys: [ENTER, ESCAPE],
    async field() {
      show(<ModelTree />);
      const row = await screen.findByRole('treeitem', { name: 'Business' });
      fireEvent.doubleClick(row);
      fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
      fireEvent.keyDown(await screen.findByRole('treeitem', { name: 'Client' }), { key: 'F2' });
      return textbox('New name');
    },
  },
  'a name on a view, in both shells': {
    keys: [ENTER, ESCAPE],
    field() {
      show(
        <LabelEditor
          edit={{
            id: 'o',
            kind: 'object',
            target: { kind: 'component', id: 'o' },
            field: 'name',
            text: 'Client',
            value: 'Client',
            multiLine: false,
            bounds: { x: 0, y: 0, width: 120, height: 55 },
            textAlignment: 2,
          }}
          viewport={{ x: 0, y: 0, k: 1 }}
          onChange={() => undefined}
          onCommit={does('commit')}
          onCancel={does('cancel')}
        />,
      );
      return screen.getByRole('textbox');
    },
  },
  'a text of the Properties': {
    keys: [ENTER],
    field() {
      show(<TextField label="Name:" value="Client" version="v" onCommit={does('commit')} />);
      return textbox('Name:');
    },
  },
  'a cell of the Properties tab': {
    keys: [ENTER, ESCAPE, { key: 'Tab' }],
    async field() {
      show(<PropertiesOfClient />);
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
      const table = await screen.findByRole('table', { name: 'User properties' });
      fireEvent.doubleClick(await within(table).findByText('Ann'));
      return screen.getByRole('combobox', { name: 'Property value' });
    },
  },
  'a cell of a manager': {
    keys: [ENTER, ESCAPE],
    async field() {
      show(<PropertiesManager modelId={MODEL} onClose={does('close')} />);
      const cell = await screen.findByRole('textbox', { name: 'New Name of owner' });
      cell.focus();
      return cell;
    },
  },
  'the font dialog': {
    keys: [ENTER, ESCAPE],
    field() {
      show(<FontDialog font={FONT} onChoose={does('choose')} onCancel={does('cancel')} />);
      return screen.getByRole('combobox', { name: 'Font:' });
    },
  },
  'Find/Replace': {
    keys: [ESCAPE],
    field() {
      show(<FindReplaceDialog canEdit />);
      act(() => {
        openFindReplace('a view');
      });
      return screen.getByRole('combobox', { name: 'Find:' });
    },
  },
  'the search of the model tree': {
    keys: [ENTER],
    field() {
      show(<SearchBar filter={NO_FILTER} onChange={() => undefined} onApply={does('apply')} />);
      return screen.getByRole('searchbox');
    },
  },
  'the quick add of a view': {
    keys: [ENTER, ESCAPE, { key: 'ArrowDown' }],
    text: 'Business Actor',
    field() {
      show(
        <QuickAdd
          at={{ x: 0, y: 0 }}
          viewpoint={undefined}
          onChoose={does('choose')}
          onClose={does('close')}
        />,
      );
      return screen.getByRole('textbox');
    },
  },
  'a text of the touch shell': {
    keys: [ENTER, ESCAPE],
    field() {
      show(<TextInput label="Name" value="Client" version="v" onCommit={does('commit')} />);
      return textbox('Name');
    },
  },
  'a text of several lines of the touch shell': {
    keys: [{ key: 'Enter', ctrlKey: true }, ESCAPE],
    field() {
      show(<TextArea label="Documentation" value="" version="v" onCommit={does('commit')} />);
      return textbox('Documentation');
    },
  },
  // Its Escape is React Aria's, which closes the sheet.
  'a sheet of the touch shell': {
    keys: [ENTER, ESCAPE],
    field() {
      show(
        <NewView
          modelId={MODEL}
          foldersRead
          open
          onCreate={() => {
            did('create');
            return undefined;
          }}
          onClose={does('close')}
        />,
      );
      return textbox('Name');
    },
  },
  // Its keys are React Aria's: Enter searches at once, and Escape empties the field.
  'a search of the touch shell': {
    keys: [ENTER, ESCAPE],
    field() {
      show(<ModelSearch modelId={MODEL} open onClose={does('close')} onChoose={does('choose')} />);
      return screen.getByRole('searchbox');
    },
  },
};

describe('the key of a composition does nothing, and the key itself does', () => {
  it.each(
    Object.entries(PLACES).flatMap(([place, { keys, text = 'Typed', field }]) =>
      keys.map((key) => ({ place, name: key.key, key, text, field })),
    ),
  )('$name in $place', async ({ key, text, field: shown }) => {
    const field = (await shown()) as HTMLInputElement;
    await readsSettled();
    fireEvent.change(field, { target: { value: text } });
    field.focus();
    did.mockClear();
    const now = () => ({
      page: document.body.textContent,
      typed: field.isConnected ? field.value : undefined,
      focused: document.activeElement === field,
      did: did.mock.calls.flat(),
    });
    const before = now();
    // The second is of a browser that ends the composition before it sends the key.
    for (const isComposing of [true, false]) {
      const leftToBrowser = fireEvent.keyDown(field, { ...key, keyCode: 229, isComposing });
      expect(now(), `isComposing: ${String(isComposing)}`).toEqual(before);
      // Chromium would empty a search field at the Escape.
      expect(leftToBrowser).toBe(!(field.type === 'search' && key === ESCAPE));
    }
    fireEvent.keyDown(field, key);
    await waitFor(() => {
      expect(now()).not.toEqual(before);
    });
  });

  it.each(['ArrowUp', 'ArrowDown'])('%s steps no number, which Chromium does itself', (key) => {
    show(<FontDialog font={FONT} onChoose={does('choose')} onCancel={does('cancel')} />);
    const size = screen.getByRole('spinbutton');
    for (const isComposing of [true, false]) {
      expect(fireEvent.keyDown(size, { key, keyCode: 229, isComposing })).toBe(false);
    }
    // A digit that is composed goes on, and so does the key itself.
    expect(fireEvent.keyDown(size, { key: '1', keyCode: 229, isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(size, { key })).toBe(true);
  });

  it('applies at the Enter that the input method did not take, such as Done of a phone', () => {
    show(<TextInput label="Name" value="Client" version="v" onCommit={does('commit')} />);
    const field = textbox('Name');
    fireEvent.change(field, { target: { value: 'Typed' } });
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 13, isComposing: true });
    expect(did.mock.calls).toEqual([['commit']]);
  });

  it.each([
    {
      place: 'a dialog',
      field: () => {
        show(<FontDialog font={FONT} onChoose={does('choose')} onCancel={does('cancel')} />);
        return screen.getByRole('combobox', { name: 'Font:' });
      },
      cancels: () => did.mock.calls.flat().includes('cancel'),
    },
    {
      place: 'a text of the touch shell',
      field: () => {
        show(<TextInput label="Name" value="Client" version="v" onCommit={does('commit')} />);
        const field = textbox('Name');
        fireEvent.change(field, { target: { value: 'Typed' } });
        return field;
      },
      cancels: () => textbox('Name').value === 'Client',
    },
  ])('gives up $place at the Escape that the input method did not take', ({ field, cancels }) => {
    fireEvent.keyDown(field(), { key: 'Escape', keyCode: 27, isComposing: true });
    expect(cancels()).toBe(true);
  });
});
