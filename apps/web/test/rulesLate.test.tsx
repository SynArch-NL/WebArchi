// @vitest-environment happy-dom

// What needs the relationship rules, read later than the view (#575), in both shells: it shows once they
// are read, without another gesture. An entry of an open menu is there from the start, disabled, so that
// it moves no other one under the pointer when the rules come; `⊕`, the pointer's shape, and the line of a
// dragged end follow them where the pointer rests; and a nesting waits for them to ask ARM's question. The
// same holds when the read of the rules fails, and is made again on the return to the window.

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { failReads, returnToWindow } from './failingReads.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate, openGates } from './gate.ts';
import {
  canvas,
  click,
  figure,
  FIRST,
  openReading,
  openView,
  point,
  pointIn,
  SECOND,
  tellChange,
  THIRD,
  types,
  useLayeredView,
} from './layeredView.tsx';
import { notices } from './notices.ts';
import { holdReadLimits } from './readLimits.ts';
import { readsSettled, renderWithProviders, server } from './render.tsx';
import { LAYERED, storedView, type StoredView } from './storedView.ts';
import { ARM, CLIENT, nest, reconnects, SERVING, useTool } from './viewQuestions.ts';

const MODEL = fixtures.MODEL_ID;
const RULES = /^\/api\/metamodel$/;
/** The services that the second and the third object show. */
const [SECOND_SERVICE, THIRD_SERVICE] = ['1202', '1214'];
/** The assignment of Client to Insurant, which the rules allow in this direction only. */
const ASSIGNMENT = '4140';
/** An association between two services, which they allow in both. */
const ASSOCIATION = 'c1';
const INVERT = 'Invert Connection Direction';

useLayeredView();
afterEach(openGates);

/** Holds the answer to the read of the rules until the gate opens. */
const holdRules = () => {
  const rules = gate();
  server.use(
    http.get('*/api/metamodel', async () => {
      await rules.passed;
      return undefined;
    }),
  );
  return rules;
};
/** Has another tab relate the two services, and waits until the view shows it. */
const associate = async (stored: StoredView) => {
  stored.relate('r1', SECOND_SERVICE, THIRD_SERVICE, 'AssociationRelationship');
  stored.byAnother.connect(ASSOCIATION, SECOND, THIRD, 'r1');
  tellChange('addComponents');
  await waitFor(() => {
    expect(figure(ASSOCIATION)).not.toBeNull();
  });
};
/** The ends of a connection's line, and the middle of its first part. */
const lineOf = (id: string) => {
  const points = (figure(id)?.querySelector('polyline')?.getAttribute('points') ?? '')
    .split(' ')
    .map((pair) => pair.split(',').map(Number));
  const [[x = 0, y = 0] = [], [toX = 0, toY = 0] = []] = points;
  const [endX = 0, endY = 0] = points.at(-1) ?? [];
  return {
    middle: { clientX: (x + toX) / 2, clientY: (y + toY) / 2 },
    end: { clientX: endX, clientY: endY },
  };
};
/** An entry of a menu. */
const entryOf = (menu: HTMLElement, name: string) => within(menu).getByRole('menuitem', { name });
const isDisabled = (entry: HTMLElement) => entry.getAttribute('aria-disabled') === 'true';
/** What a menu lists, in its order. */
const listed = (menu: HTMLElement) =>
  [...menu.querySelectorAll('[role^="menuitem"], [role="separator"]')].map(
    (each) => `${each.getAttribute('role') ?? ''} ${each.textContent}`,
  );
const cursor = () => canvas()?.style.cursor;
/** Time for whatever would still be asked or sent. */
const pause = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
/**
 * Holds what a menu that opened before the rules were read does with an entry that they decide: it waits
 * in its place, disabled, and can be chosen there once `come` has the rules read, when they allow it. No
 * entry comes, goes, or loses the focus.
 */
const expectWaits = async (
  menu: HTMLElement,
  name: string,
  allowed: boolean,
  come: () => void | Promise<void>,
) => {
  const entry = entryOf(menu, name);
  expect(isDisabled(entry)).toBe(true);
  // The focus lies on an entry, as it does from the keys on.
  const focused = menu.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
  act(() => {
    focused?.focus();
  });
  expect(document.activeElement).toBe(focused);
  const before = listed(menu);
  fireEvent.click(entry);
  await come();
  await readsSettled();
  await waitFor(() => {
    expect(isDisabled(entryOf(menu, name))).toBe(!allowed);
  });
  expect(menu.isConnected).toBe(true);
  expect(listed(menu)).toEqual(before);
  expect(document.activeElement).toBe(focused);
};

describe('the rules read later than the view, in the classic shell (#575)', () => {
  /** Opens the menu of a connection, which a press on its line selects. */
  const menuOf = (connection: string) => {
    const at = lineOf(connection).middle;
    point('pointerdown', at);
    point('pointerup', at);
    fireEvent.contextMenu(canvas() ?? document.body, at);
    return screen.findByRole('menu', { name: 'View menu' });
  };

  it('offers Invert Connection Direction in the open menu, in the place where it waited', async () => {
    const rules = holdRules();
    const stored = await openReading();
    await associate(stored);
    const menu = await menuOf(ASSOCIATION);
    await expectWaits(menu, INVERT, true, rules.open);
    fireEvent.click(entryOf(menu, INVERT));
    await waitFor(() => {
      expect(types(stored)).toEqual(['invertRelationships']);
    });
  });

  it('keeps it disabled there when the rules refuse the other direction, and leaves it out of the next menu', async () => {
    const rules = holdRules();
    const stored = await openReading();
    const menu = await menuOf(ASSIGNMENT);
    await expectWaits(menu, INVERT, false, rules.open);
    fireEvent.click(entryOf(menu, INVERT));
    expect(menu.isConnected).toBe(true);
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(within(await menuOf(ASSIGNMENT)).queryByRole('menuitem', { name: INVERT })).toBeNull();
    expect(types(stored)).toEqual([]);
  });

  it.each(['Association relation', 'Magic Connector'])(
    "shows with the pointer's shape that %s may start where the pointer rests",
    async (tool) => {
      const rules = holdRules();
      await openReading();
      useTool(tool);
      point('pointermove', pointIn(CLIENT));
      await pause();
      expect(cursor()).toBe('not-allowed');
      rules.open();
      await waitFor(() => {
        expect(cursor()).toBe('crosshair');
      });
    },
  );

  it('moves the end that is held over an element there, when it is let go without another move', async () => {
    const rules = holdRules();
    await openReading();
    const dryRun = gate();
    dryRun.open();
    const sent = reconnects(dryRun);
    const { middle, end } = lineOf(SERVING);
    point('pointerdown', middle);
    point('pointerup', middle);
    const to = pointIn(CLIENT);
    point('pointerdown', end);
    point('pointermove', to);
    await pause();
    expect(cursor()).toBe('not-allowed');
    rules.open();
    await waitFor(() => {
      expect(cursor()).not.toBe('not-allowed');
    });
    point('pointerup', to);
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Reconnect' })).getByRole('button', {
        name: 'Yes',
      }),
    );
    await waitFor(() => {
      expect(sent).toEqual(['reconnect']);
    });
  });

  const armAsks = () => screen.queryByRole(ARM.role, { name: ARM.title });
  /** The services have no relationships, so that only the rules keep ARM from its question. */
  const unrelated = () => {
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
  };
  it("asks ARM's question about a nesting once they are read", async () => {
    const rules = holdRules();
    const stored = await openReading();
    unrelated();
    nest();
    await pause();
    expect([armAsks(), types(stored)]).toEqual([null, []]);
    rules.open();
    await waitFor(() => {
      expect(armAsks()).not.toBeNull();
    });
    fireEvent.click(screen.getByRole(ARM.answer[0], { name: ARM.answer[1] }));
    await waitFor(() => {
      expect(types(stored)).toEqual([ARM.stores]);
    });
  });

  it("stores a nesting without ARM's question when they cannot be read", async () => {
    failReads(RULES);
    const stored = await openView();
    unrelated();
    nest();
    await waitFor(() => {
      expect(types(stored)).toEqual(['reparentComponents']);
    });
    expect(armAsks()).toBeNull();
  });

  it('does not make a nesting when they are not read in time', async () => {
    holdRules();
    const stored = await openReading();
    const limits = holdReadLimits();
    nest();
    await limits.pass(1);
    await waitFor(() => {
      expect(notices()).toEqual([
        expect.stringContaining('was not done: the App API did not answer in time'),
      ]);
    });
    expect([armAsks(), types(stored)]).toEqual([null, []]);
  });

  it('shows the same once a read that failed is made again', async () => {
    const answer = failReads(RULES);
    const stored = await openView();
    await associate(stored);
    await readsSettled();
    await expectWaits(await menuOf(ASSOCIATION), INVERT, true, () => {
      answer();
      return returnToWindow();
    });
  });
});

describe('the rules read later than the view, in the touch shell (#575)', () => {
  beforeEach(() => {
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    switchShell('touch');
  });
  afterEach(() => {
    window.location.hash = '#/';
    resetShell();
  });
  const handle = () => canvas()?.querySelector('[data-connect-handle]') ?? null;
  /** Shows the Layered View to its editor. */
  const show = async () => {
    const stored = storedView();
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'editor', manage: false } }),
      ),
    );
    renderWithProviders(<App />);
    await waitFor(() => {
      expect(figure(FIRST)).not.toBeNull();
    });
    return stored;
  };
  /** Opens the menu of what lies at a point by a right click, which selects it. */
  const menuAt = (at: { clientX: number; clientY: number }) => {
    act(() => {
      const press = { bubbles: true, cancelable: true, button: 2, ...at };
      canvas()?.dispatchEvent(
        new PointerEvent('pointerdown', { ...press, pointerType: 'mouse', pointerId: 1 }),
      );
      canvas()?.dispatchEvent(new MouseEvent('contextmenu', press));
    });
    return screen.findByRole('menu');
  };

  it('shows the handle of an element that was selected before', async () => {
    const rules = holdRules();
    await show();
    act(() => {
      click(CLIENT);
    });
    await screen.findByRole('toolbar', { name: /Client/ });
    await pause();
    expect(handle()).toBeNull();
    rules.open();
    await waitFor(() => {
      expect(handle()?.getAttribute('data-connect-handle')).toBe(CLIENT);
    });
  });

  it("offers Connect… in an element's open menu, in the place where it waited", async () => {
    const rules = holdRules();
    await show();
    const menu = await menuAt(pointIn(CLIENT));
    await expectWaits(menu, 'Connect…', true, rules.open);
    fireEvent.click(entryOf(menu, 'Connect…'));
    await screen.findByRole('dialog', { name: 'Connect from Client' });
  });

  it.each([
    ['offers Invert Connection Direction', 'that they allow', SERVING, true],
    ['keeps Invert Connection Direction disabled', 'that they refuse', ASSIGNMENT, false],
  ] as const)(
    '%s in the open menu of a connection %s, in the place where it waited',
    async (_does, _which, connection, allowed) => {
      const rules = holdRules();
      await show();
      const at = lineOf(connection).middle;
      await expectWaits(await menuAt(at), INVERT, allowed, rules.open);
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
      });
      // The next menu has what the rules say from its start.
      const next = within(await menuAt(at)).queryByRole('menuitem', { name: INVERT });
      expect(next === null ? undefined : isDisabled(next)).toBe(allowed ? false : undefined);
    },
  );

  it('shows the same once a read that failed is made again', async () => {
    const answer = failReads(RULES);
    await show();
    await readsSettled();
    const menu = await menuAt(pointIn(CLIENT));
    expect(handle()).toBeNull();
    await expectWaits(menu, 'Connect…', true, () => {
      answer();
      return returnToWindow();
    });
    expect(handle()?.getAttribute('data-connect-handle')).toBe(CLIENT);
  });
});
