// @vitest-environment happy-dom

// What is typed in the Properties while another tab deletes what is selected (#571), in the whole
// classic shell: the view and the model tree take what is gone out of the selection, which is no
// choice of the user. The rule itself is held by leaving.test.tsx.

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Operation } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import * as fixtures from './fixtures/archisurance.ts';
import {
  click,
  FIRST,
  figure,
  open,
  openView,
  pointIn,
  point,
  row,
  SECOND,
  select,
  tellChange,
  THIRD,
  useLayeredView,
} from './layeredView.tsx';
import { gate } from './gate.ts';
import { readsSettled, server } from './render.tsx';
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
const type = (field: HTMLElement, value: string) => {
  field.focus();
  fireEvent.input(field, { target: { value } });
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
  });

  it('stays when the linked tree selects what the user selected in the view', async () => {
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
    const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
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
  });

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
    const [folderId, folder] =
      Object.entries(fixtures.folders).find(([, each]) =>
        each.items.some(({ label }) => label === 'Client'),
      ) ?? [];
    server.use(
      http.get(`*/api/models/:modelId/tree/${folderId ?? ''}`, () =>
        HttpResponse.json({
          ...folder,
          items: folder?.items.filter(({ label }) => label !== 'Customer'),
        }),
      ),
    );
    act(() => {
      tellChange('delete');
    });
    await screen.findByRole('heading', { name: /^Client/ });
    await readsSettled();
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('Half a na');
    expect(stored.sent).toEqual([]);
  });
});
