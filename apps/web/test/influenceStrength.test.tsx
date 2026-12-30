// @vitest-environment happy-dom

// The strength of an influence in the label of its connection (#654), in the open view of both shells:
// a change of it shows there, by the user in the details, by an Undo and a Redo, and by someone else;
// and the editor of the label begins with the name and stores the name.

import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const layered = fixtures.views[LAYERED];
const client = fixtures.concepts['1337'];
if (layered === undefined || client === undefined) {
  throw new Error('The fixtures lack the Layered View or Client');
}
const INFLUENCE = 'an-influence';
const LINE = 'its-connection';
/** The middle of the connection, between two objects of 120 by 55 in a place without figures. */
const MIDDLE = { x: 1260, y: 47 };

useLayoutHeight(4000);
useFixtureServer();

/** What the app-api stores of the influence, and how often it changed. */
let stored: { name: string; strength: string };
let changes: number;
let sent: Operation[];
const version = () => `v-${String(changes)}`;

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  stored = { name: 'helps', strength: '' };
  changes = 0;
  sent = [];
  const influence = () => ({
    id: INFLUENCE,
    kind: 'relationship',
    type: 'InfluenceRelationship',
    label: stored.name,
    ...stored,
  });
  const end = (id: string, element: string, x: number, sourceConnections: readonly object[]) => ({
    eClass: 'DiagramModelArchimateObject',
    id,
    archimateElement: element,
    bounds: { eClass: 'Bounds', x, y: 20, width: 120, height: 55 },
    features: [],
    children: [],
    targetConnections: [],
    sourceConnections,
  });
  const line = {
    eClass: 'DiagramModelArchimateConnection',
    id: LINE,
    archimateRelationship: INFLUENCE,
    source: 'from',
    target: 'to',
    features: [],
    bendpoints: [],
    sourceConnections: [],
    targetConnections: [],
  };
  server.use(
    http.get(`*/api/models/${MODEL}/views/:viewId`, () =>
      HttpResponse.json({
        ...layered,
        view: {
          ...layered.view,
          children: [
            ...(layered.view.children as readonly unknown[]),
            end('from', '1337', 1000, [line]),
            end('to', '1368', 1400, []),
          ],
        },
        concepts: [...layered.concepts, influence()],
      }),
    ),
    http.get(`*/api/models/${MODEL}/concepts/${INFLUENCE}`, () =>
      HttpResponse.json({ ...client, ...influence(), version: version() }),
    ),
    http.get(`*/api/models/${MODEL}/concepts/${INFLUENCE}/:list`, () =>
      HttpResponse.json({ items: [] }),
    ),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      const before = stored;
      if (operation.type === 'setStrength') {
        stored = { ...stored, strength: operation.strength };
      } else if (operation.type === 'rename') {
        stored = { ...stored, name: operation.name };
      }
      changes += 1;
      return HttpResponse.json({
        ...recorded.renameResult,
        versions: [{ target: { kind: 'concept', id: INFLUENCE }, version: version() }],
        inverse: { ...operation, ...before, expected: version() },
      });
    }),
  );
});
afterEach(async () => {
  cleanup();
  await readsSettled();
  vi.unstubAllGlobals();
  resetShell();
});

const host = () => document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
const canvas = () => host()?.querySelector<SVGSVGElement>(':scope > div > svg, :scope > svg');
const label = () => canvas()?.querySelector(`[data-id="${LINE}"] text`)?.textContent;
const shows = (text: string) =>
  waitFor(() => {
    expect(label()).toBe(text);
  });

/** Opens the view in a shell and selects the connection by a tap on the middle of it. */
async function select(shell: 'touch' | 'classic', text: string) {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell(shell);
  renderWithProviders(<App />);
  await shows(text);
  await readsSettled();
  const [, left = 0, top = 0, scale = 1] = (
    /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(
      canvas()?.querySelector(':scope > g')?.getAttribute('transform') ?? '',
    ) ?? []
  ).map(Number);
  const at = { clientX: MIDDLE.x * scale + left, clientY: MIDDLE.y * scale + top };
  act(() => {
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'touch', ...at }),
      );
    }
  });
  await readsSettled();
}
const press = (key: string, ctrlKey = false) => {
  fireEvent.keyDown(host() ?? document.body, { key, ctrlKey });
};

describe.each(['touch', 'classic'] as const)('the strength in a view of the %s shell', (shell) => {
  it('shows as it is set, undone, done again, and changed by someone else', async () => {
    await select(shell, 'helps');
    if (shell === 'touch') {
      fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    }
    const field = await screen.findByRole('textbox', { name: /^Strength/ });
    fireEvent.change(field, { target: { value: '++' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await shows('helps ++');
    await readsSettled();
    press('z', true);
    await shows('helps');
    await readsSettled();
    press('y', true);
    await shows('helps ++');
    await readsSettled();
    expect(sent.map((operation) => operation.type)).toEqual(Array(3).fill('setStrength'));

    stored = { ...stored, strength: '--' };
    const lastChange = { by: 'someone-else', at: '2026-12-30T10:00:00.000Z', operation: 'x' };
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('change', { lastChange, operations: ['setStrength'] });
    });
    await shows('helps --');
  });

  it('stays out of the editor of the label, which stores the name', async () => {
    stored = { name: 'helps', strength: '++' };
    await select(shell, 'helps ++');
    press('F2');
    const editor = await screen.findByRole('textbox', { name: 'Label' });
    expect(editor).toHaveProperty('value', 'helps');
    fireEvent.input(editor, { target: { value: 'hinders' } });
    fireEvent.keyDown(editor, { key: 'Enter' });
    await shows('hinders ++');
    expect(sent).toMatchObject([{ type: 'rename', name: 'hinders' }]);
  });
});
