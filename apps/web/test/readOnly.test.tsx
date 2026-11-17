// @vitest-environment happy-dom

// The workbench of a reader (ADR-0016, the slice `model-access`): no palette, no edits in the
// menus, the fields of the Properties panel disabled, and the edit keys refused with a message;
// Save As Template... for an owner only; and the way back to the library when the model can no
// longer be read.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { takeLostAccess } from '../src/library/lostAccess.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

// happy-dom lays nothing out; the tree's virtualiser reads the height of its scroll element.
const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 4000,
  });
});
afterAll(() => {
  if (offsetHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  }
});
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  window.location.hash = '';
  takeLostAccess();
});

const READ_ONLY = 'You may read this model, not change it.';

const withRole = (role: 'reader' | 'editor' | 'owner') => {
  server.use(
    http.get('*/api/models/:modelId', () =>
      HttpResponse.json({ ...fixtures.model, access: { role, manage: role === 'owner' } }),
    ),
  );
};

const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};

async function openWorkbench() {
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(
    () => {
      expect(row('Layered View')).toBeTruthy();
    },
    { timeout: 5000 },
  );
}

function menuItems(): string[] {
  return (
    within(screen.getByRole('menu'))
      .getAllByRole('menuitem')
      // The icon, the label, and the keys: the label is the second span.
      .map((item) => item.children[1]?.textContent ?? '')
  );
}

describe("a reader's workbench", () => {
  it('shows no palette, no edits in the menus, disabled fields, and refuses the edit keys', async () => {
    withRole('reader');
    await openWorkbench();
    fireEvent.click(row('Layered View'));
    fireEvent.doubleClick(row('Layered View'));
    await waitFor(() => {
      expect(document.querySelector('[data-view] svg')).not.toBeNull();
    });
    expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();

    fireEvent.contextMenu(row('Layered View'), { clientX: 20, clientY: 20 });
    const items = menuItems();
    expect(items).toContain('Open View');
    expect(items).toContain('Properties');
    for (const edit of [
      'New',
      'Cut',
      'Paste',
      'Delete',
      'Rename...',
      'Duplicate',
      'Import',
      'Save As Template...',
    ]) {
      expect(items, edit).not.toContain(edit);
    }
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    // The Main tab of the selected view: its name cannot be edited.
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    expect(name.closest('fieldset')?.disabled).toBe(true);

    // Delete does nothing but say why.
    fireEvent.keyDown(row('Layered View'), { key: 'Delete' });
    expect((await screen.findByText(READ_ONLY)).textContent).toBe(READ_ONLY);
  }, 30_000);

  it('offers Save As Template... to an owner and not to an editor, who edits', async () => {
    withRole('editor');
    await openWorkbench();
    fireEvent.contextMenu(row('Layered View'), { clientX: 20, clientY: 20 });
    const items = menuItems();
    expect(items).toContain('Delete');
    expect(items).toContain('Rename...');
    expect(items).not.toContain('Save As Template...');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    cleanup();

    withRole('owner');
    await openWorkbench();
    fireEvent.contextMenu(row('Layered View'), { clientX: 20, clientY: 20 });
    expect(menuItems()).toContain('Save As Template...');
  }, 30_000);

  it('goes back to the library with a message when the model can no longer be read', async () => {
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    renderWithProviders(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' }, { timeout: 10_000 });
    await waitFor(
      () => {
        expect(row('Business')).toBeTruthy();
      },
      { timeout: 10_000 },
    );
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(403, 'Forbidden', 'You have no access to this model'),
      ),
      http.get('*/api/models/:modelId/tree/:folderId', () =>
        refused(403, 'Forbidden', 'You have no access to this model'),
      ),
    );
    // A read of a folder meets the refusal, the model is read again, and the way out follows.
    fireEvent.click(row('Business'));
    fireEvent.keyDown(row('Business'), { key: 'ArrowRight' });
    await waitFor(
      () => {
        expect(window.location.hash).toBe('#/');
      },
      { timeout: 10_000 },
    );
    const notice = screen.queryByText('You no longer have access to Archisurance.');
    if (notice === null) {
      // Without a hashchange event in this DOM the library did not render; the mark is there.
      expect(takeLostAccess()).toEqual({ name: 'Archisurance', deleted: false });
    }
  }, 30_000);
});
