// @vitest-environment happy-dom

// The model's tools in the touch shell (#176): the tools in `⋯`, the Validator's sheet with its
// count and an issue that shows its object, the objects whose ID no new object may have with their
// repair and its Undo (#459), "About this type", the model's ARM settings and
// appearance defaults, and the managers, on the Layered View of Archisurance.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { openFindReplace } from '../src/model/findReplace.ts';
import { closeManager } from '../src/model/managers.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { validation } from './fixtures/validation.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  act(() => {
    closeManager();
  });
  vi.unstubAllGlobals();
  resetShell();
});

const withRole = (role: 'reader' | 'editor') => {
  server.use(
    http.get(`*/api/models/${MODEL}`, () =>
      HttpResponse.json({ ...fixtures.model, access: { role, manage: false } }),
    ),
  );
};

/** Answers every operation as made, and keeps it. */
function recordOperations(): OperationRequest[] {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      return HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: body.operation,
      });
    }),
  );
  return sent;
}

/** Shows the Layered View in the touch shell, and answers with what it reads by. */
async function showLayered() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  const { client } = renderWithProviders(<App />);
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
  });
  return { client };
}

/** Chooses an entry of the bar's `⋯`. */
async function more(name: string) {
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  const menu = await screen.findByRole('menu');
  fireEvent.click(within(menu).getByRole('menuitem', { name }));
}

const itemsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

/**
 * Lists the Layered View as an object whose ID no new object may have, answers its repair and the
 * Undo and Redo of it as made, and reads the view by the ID that it has now, and by no other.
 */
function viewRepairRoutes(): OperationRequest[] {
  const sent: OperationRequest[] = [];
  const layered = fixtures.views[LAYERED];
  if (layered === undefined) {
    throw new Error('No Layered View');
  }
  server.use(
    http.get('*/api/models/:modelId/validation', () =>
      HttpResponse.json({
        ...validation,
        invalidIds: [
          {
            kind: 'view',
            id: LAYERED,
            type: 'ArchimateDiagramModel',
            name: 'Layered View',
            problem: 'WhiteSpace',
            version: 'v-view',
          },
        ],
      }),
    ),
    // The view is read by the ID that it has now, and by no other.
    http.get('*/api/models/:modelId/views/:viewId', ({ params }) => {
      const id = String(params.viewId);
      const last = sent.at(-1)?.operation;
      const current = last?.type === 'changeId' ? last.id : LAYERED;
      return id === current
        ? HttpResponse.json({ ...layered, view: { ...layered.view, id } })
        : HttpResponse.json({ code: 'ViewNotFound', message: `No view ${id}` }, { status: 404 });
    }),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      const { operation } = body;
      if (operation.type !== 'changeId') {
        return HttpResponse.json({}, { status: 400 });
      }
      return HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [{ target: { kind: 'view', id: operation.id }, version: 'v-new' }],
        inverse: {
          type: 'changeId',
          target: { kind: 'view', id: operation.id },
          id: operation.target.id,
          expected: 'v-new',
          restore: true,
        },
      });
    }),
  );
  return sent;
}

/** Repairs the Layered View's ID in the Validator sheet, and answers the new ID once the route has it. */
async function repairLayered(sent: readonly OperationRequest[]): Promise<string> {
  await more('Validate Model');
  const sheet = await screen.findByRole('dialog', { name: 'Validator' });
  const list = await within(sheet).findByRole('list', { name: 'IDs to repair' });
  fireEvent.click(within(list).getByRole('button', { name: 'New ID for Layered View' }));
  await waitFor(() => {
    expect(sent).toHaveLength(1);
  });
  const [repair] = sent;
  const newId = repair?.operation.type === 'changeId' ? repair.operation.id : '';
  await waitFor(() => {
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${newId}`);
  });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
  return newId;
}

const drawnView = (id: string) =>
  document.querySelector(`[data-view="${id}"] > div > svg`) !== null;

describe("the touch shell's model tools", () => {
  it("offers an editor the model's tools in `⋯`, and a reader all but the managers", async () => {
    withRole('editor');
    await showLayered();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(itemsOf(await screen.findByRole('menu'))).toEqual(
      expect.arrayContaining([
        'Find/Replace in View…',
        'Find/Replace in Model…',
        'Validate Model',
        'Properties Manager…',
        'Specializations Manager…',
      ]),
    );
    cleanup();
    withRole('reader');
    await showLayered();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const items = itemsOf(await screen.findByRole('menu'));
    expect(items).toEqual(expect.arrayContaining(['Find/Replace in Model…', 'Validate Model']));
    expect(items).not.toContain('Properties Manager…');
  });

  it("validates in its sheet, counts the issues beside `⤢`, and shows an issue's object", async () => {
    withRole('editor');
    // The element of the possible duplicate "phone", read before its sheet shows.
    server.use(
      http.get('*/api/models/:modelId/concepts/1536', () =>
        HttpResponse.json({
          ...fixtures.concepts['1337'],
          id: '1536',
          name: 'phone',
          type: 'BusinessInterface',
        }),
      ),
    );
    await showLayered();
    expect(screen.queryByRole('button', { name: /^The Validator: / })).toBeNull();
    await more('Validate Model');
    const sheet = await screen.findByRole('dialog', { name: 'Validator' });
    const warnings = await within(sheet).findByRole('list', { name: /^Warnings/ });
    // A possible duplicate, whose explanation shows on request.
    const phone = within(warnings).getAllByRole('button', { name: /phone/ })[0];
    if (phone === undefined) {
      throw new Error('No issue of phone.');
    }
    const explanation = within(phone.closest('li') as HTMLElement).getByRole('button', {
      name: 'Explanation',
    });
    fireEvent.click(explanation);
    expect(explanation.getAttribute('aria-expanded')).toBe('true');
    // A tap shows the element's sheet, and the count stays beside `⤢`.
    fireEvent.click(phone);
    expect(await screen.findByRole('dialog', { name: /phone/ })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Validator' })).toBeNull();
    expect(screen.getByRole('button', { name: /^The Validator: \d+ issues$/ })).toBeTruthy();
  });

  it('counts one issue as one issue, and tells the time in the language of the interface (#328)', async () => {
    withRole('editor');
    const [only] = validation.issues;
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, issues: [only] }),
      ),
    );
    await showLayered();
    // The time is formatted for English (ADR-0013), not for the browser's own language.
    const formats = vi.spyOn(Intl, 'DateTimeFormat');
    const browsers = vi.spyOn(Date.prototype, 'toLocaleTimeString');
    await more('Validate Model');
    const sheet = await screen.findByRole('dialog', { name: 'Validator' });
    expect(await within(sheet).findByRole('list', { name: 'Warnings (1 item)' })).toBeTruthy();
    expect(within(sheet).getByText(/^Archisurance: validated at /)).toBeTruthy();
    expect(formats.mock.calls.length).toBeGreaterThan(0);
    expect(formats.mock.calls.filter(([locale]) => locale !== 'en')).toEqual([]);
    expect(browsers).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: 'The Validator: 1 issue' })).toBeTruthy();
  });

  it.each([{ found: 'issues' }, { found: 'nothing' }])(
    'tells in its sheet and by its count that the model changed since it found $found (#307)',
    async ({ found }) => {
      withRole('editor');
      const issues = found === 'nothing' ? [] : validation.issues;
      server.use(
        http.get('*/api/models/:modelId/validation', () =>
          HttpResponse.json({ ...validation, issues }),
        ),
      );
      const { client } = await showLayered();
      await more('Validate Model');
      const sheet = await screen.findByRole('dialog', { name: 'Validator' });
      const validated = await within(sheet).findByText(/^Archisurance: validated at /);
      const changed = 'The model has changed since.';
      expect(within(sheet).queryByText(changed)).toBeNull();
      const count = `The Validator: ${String(issues.length)} issues`;
      expect(screen.getByRole('button', { name: count, hidden: true })).toBeTruthy();

      // Someone else changes the model, whose last change the next read of it tells.
      const lastChange = {
        by: 'urn:user',
        at: '2026-10-17T12:00:00.000Z',
        operation: 'rename',
      } as const;
      server.use(
        http.get(`*/api/models/${MODEL}`, () =>
          HttpResponse.json({
            ...fixtures.model,
            access: { role: 'editor', manage: false },
            lastChange,
          }),
        ),
        http.get('*/api/models/:modelId/validation', () =>
          HttpResponse.json({ ...validation, issues, lastChange }),
        ),
      );
      await act(() => client.refetchQueries({ queryKey: queryKeys.model(MODEL), exact: true }));
      await waitFor(() => {
        expect(validated.textContent).toContain(changed);
      });
      const past = screen.getByRole('button', { name: `${count}. ${changed}`, hidden: true });

      // The next validation is of the model as it is now.
      fireEvent.click(within(sheet).getByRole('button', { name: 'Validate' }));
      await waitFor(() => {
        expect(past.getAttribute('aria-label')).toBe(count);
      });
      expect(within(sheet).queryByText(changed)).toBeNull();
    },
  );

  it('lists the objects whose ID no new object may have, and repairs one with Undo (#459)', async () => {
    withRole('editor');
    // An ID of 250 characters, which no address takes: only its version reaches the object.
    const long = `long-${'x'.repeat(245)}`;
    const entry = {
      kind: 'concept',
      id: long,
      type: 'BusinessActor',
      name: 'Long Actor',
      problem: 'TooLong',
      version: 'v-long',
    } as const;
    let repaired = false;
    const sent: OperationRequest[] = [];
    // The repair waits until the test lets it answer.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, issues: [], invalidIds: repaired ? [] : [entry] }),
      ),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        await gate;
        const { operation } = body;
        if (operation.type !== 'changeId') {
          return HttpResponse.json({}, { status: 400 });
        }
        repaired = operation.restore !== true;
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [{ target: { kind: 'concept', id: operation.id }, version: 'v-new' }],
          inverse: {
            type: 'changeId',
            target: { kind: 'concept', id: operation.id },
            id: operation.target.id,
            expected: 'v-new',
            restore: true,
          },
        });
      }),
    );
    await showLayered();
    await more('Validate Model');
    const sheet = await screen.findByRole('dialog', { name: 'Validator' });
    const list = await within(sheet).findByRole('list', { name: 'IDs to repair' });
    expect(within(list).getByText('Long Actor')).toBeTruthy();
    // A long ID is shortened after 60 characters, with its count, beside the object's name.
    expect(list.textContent).toContain(
      `ID ${long.slice(0, 60)}… (250 characters) The ID has more than 200 characters, which no address takes.`,
    );
    // Archi's checks found nothing; OK speaks of them only, not of the ID to repair.
    expect(within(sheet).getByText('The checks find nothing else.')).toBeTruthy();
    expect(within(sheet).queryByText('Everything is OK')).toBeNull();

    const button = within(list).getByRole('button', { name: 'New ID for Long Actor' });
    fireEvent.click(button);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // It waits while the repair is under way: a second press would send the same version again.
    expect(button.hasAttribute('disabled')).toBe(true);
    release();
    const [repair] = sent;
    const newId = repair?.operation.type === 'changeId' ? repair.operation.id : '';
    // A new ID as Archi makes one (UUIDFactory.createID).
    expect(newId).toMatch(/^id-[0-9a-f]{32}$/);
    expect(repair?.operation).toEqual({
      type: 'changeId',
      target: { kind: 'concept', id: long },
      id: newId,
      expected: 'v-long',
    });
    // The validation is read again, and the object has left the list.
    await waitFor(() => {
      expect(within(sheet).queryByRole('list', { name: 'IDs to repair' })).toBeNull();
    });

    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo New ID' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toEqual({
      type: 'changeId',
      target: { kind: 'concept', id: newId },
      id: long,
      expected: 'v-new',
      restore: true,
    });
  });

  it('shows a reader the objects whose ID no new object may have, without their repair (#459)', async () => {
    withRole('reader');
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({
          ...validation,
          invalidIds: [
            {
              kind: 'view',
              id: 'a view',
              type: 'ArchimateDiagramModel',
              name: '',
              problem: 'WhiteSpace',
              version: 'v-view',
            },
          ],
        }),
      ),
    );
    await showLayered();
    await more('Validate Model');
    const sheet = await screen.findByRole('dialog', { name: 'Validator' });
    const list = await within(sheet).findByRole('list', { name: 'IDs to repair' });
    expect(within(list).getByText('ID a view')).toBeTruthy();
    expect(within(list).queryByRole('button')).toBeNull();
    // The issues of Archi's checks follow it.
    expect(await within(sheet).findByRole('list', { name: /^Warnings/ })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    // The count holds the ID to repair as an error, above the warnings of Archi's checks.
    const count = screen.getByRole('button', {
      name: `The Validator: ${String(validation.issues.length + 1)} issues`,
    });
    expect(count.querySelector('img')?.getAttribute('src')).toMatch(/hammer\/error\.png$/);
  });

  it('follows a view that the Validator gives a new ID, and its Undo and Redo, in the route (#459)', async () => {
    withRole('editor');
    const sent = viewRepairRoutes();
    await showLayered();
    const newId = await repairLayered(sent);
    await waitFor(() => {
      expect(drawnView(newId)).toBe(true);
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Undo New ID' }));
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    });
    await waitFor(() => {
      expect(drawnView(LAYERED)).toBe(true);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Redo New ID' }));
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${newId}`);
    });
    expect(
      sent.map(({ operation }) => (operation.type === 'changeId' ? operation.id : '')),
    ).toEqual([newId, LAYERED, newId]);
  });

  it('leaves the old address of a view that the Validator gave a new ID, as a view that is gone (#459)', async () => {
    withRole('editor');
    const sent = viewRepairRoutes();
    await showLayered();
    const newId = await repairLayered(sent);
    await waitFor(() => {
      expect(drawnView(newId)).toBe(true);
    });
    // Back, or a link, to the old address: no view has that ID any more.
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}`);
    });
    expect(await screen.findByText('The view no longer exists.')).toBeTruthy();
    expect(await screen.findByRole('dialog', { name: 'Views' })).toBeTruthy();
    expect(document.querySelector(`[data-view="${LAYERED}"]`)).toBeNull();
  });

  it('keeps the components selected in a view that the Validator gives a new ID (#459)', async () => {
    withRole('editor');
    const sent = viewRepairRoutes();
    await showLayered();
    const svg = document.querySelector(`[data-view="${LAYERED}"] > div > svg`);
    if (svg === null) {
      throw new Error('No Layered View');
    }
    svg.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        button: 2,
        pointerType: 'mouse',
        clientX: 1,
        clientY: 1,
      }),
    );
    svg.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 1 }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Select All' }));
    const before = (
      await screen.findByRole('toolbar', { name: /^Actions of \d+ selected objects$/ })
    ).getAttribute('aria-label');
    const newId = await repairLayered(sent);
    await waitFor(() => {
      expect(drawnView(newId)).toBe(true);
    });
    const after = await screen.findByRole('toolbar', { name: /^Actions of \d+ selected objects$/ });
    expect(after.getAttribute('aria-label')).toBe(before);
  });

  it('shows "About this type" of a selected element in the details sheet', async () => {
    withRole('editor');
    await showLayered();
    // Nothing selected, the details sheet shows the view, whose hint is its viewpoint's.
    const sheet = screen.getByRole('complementary', { name: 'Details' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show the details' }));
    const about = await within(sheet).findByRole('button', { name: 'About this type' });
    fireEvent.click(about);
    expect(await within(sheet).findByRole('article', { name: /^Hint: / })).toBeTruthy();
  });

  it("changes the model's ARM settings and a default colour in the model's sheet", async () => {
    withRole('editor');
    const sent = recordOperations();
    await showLayered();
    await more('Model Properties');
    const sheet = await screen.findByRole('dialog', { name: /Archisurance/ });
    const nested = await within(sheet).findByRole('checkbox', {
      name: 'Enable implicit connections in Views for nested elements',
    });
    fireEvent.click(nested);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'setArmSettings' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Business elements' }));
    // The colour's swatch, beside the figures of the same class.
    const actor = within(sheet)
      .getAllByLabelText('Business Actor')
      .find((each) => each.getAttribute('type') === 'color');
    if (actor === undefined) {
      throw new Error('No colour of Business Actor.');
    }
    fireEvent.change(actor, { target: { value: '#ff8800' } });
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({
      type: 'setAppearanceDefaults',
      defaults: { fillColours: { BusinessActor: '#ff8800' } },
    });

    // A colour that an open picker moved to applies as its group folds (#571).
    fireEvent.input(actor, { target: { value: '#123456' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Business elements' }));
    expect(actor.isConnected).toBe(false);
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]?.operation).toMatchObject({
      defaults: { fillColours: { BusinessActor: '#123456' } },
    });
  });

  it('shows the stored default colour again after an edit that was refused (#305)', async () => {
    withRole('editor');
    const sent: unknown[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }),
    );
    await showLayered();
    await more('Model Properties');
    const sheet = await screen.findByRole('dialog', { name: /Archisurance/ });
    const line = await within(sheet).findByLabelText<HTMLInputElement>('Element line colour');
    const stored = line.value;
    fireEvent.change(line, { target: { value: '#ff8800' } });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
      expect(line.value).toBe(stored);
    });
  });

  it('finds in the model match after match, each in its sheet under the dialog', async () => {
    withRole('editor');
    // The find read: Client first, then Insurant after it.
    const asked: (string | null)[] = [];
    const match = (id: string, name: string, type: string) => ({
      id,
      kind: 'element',
      name,
      text: name,
      type,
      path: [],
    });
    server.use(
      http.get('*/api/models/:modelId/find', ({ request }) => {
        const from = new URL(request.url).searchParams.get('from');
        asked.push(from);
        const next =
          from === '1337'
            ? match('1368', 'Insurant', 'BusinessRole')
            : match('1337', 'Client', 'BusinessActor');
        return HttpResponse.json({ matches: [], total: 0, next });
      }),
    );
    await showLayered();
    await more('Find/Replace in Model…');
    const dialog = await screen.findByRole('dialog', { name: 'Find/Replace' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Find:' }), {
      target: { value: 'i' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find' }));
    expect(await screen.findByRole('dialog', { name: /Client/ })).toBeTruthy();
    // The dialog stays over the sheet, and Find goes on from the match shown.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find' }));
    expect(await screen.findByRole('dialog', { name: /Insurant/ })).toBeTruthy();
    expect(asked).toEqual([null, '1337']);
  });

  it("replaces by the found match's stored name, and finds on from another object's sheet", async () => {
    withRole('editor');
    const sent = recordOperations();
    const asked: (string | null)[] = [];
    server.use(
      http.get('*/api/models/:modelId/find', ({ request }) => {
        asked.push(new URL(request.url).searchParams.get('from'));
        return HttpResponse.json({
          matches: [],
          total: 0,
          next: {
            id: '1337',
            kind: 'element',
            name: 'Client',
            text: 'Client',
            type: 'BusinessActor',
            path: [],
          },
        });
      }),
    );
    await showLayered();
    // The sheet of the model, whose label is not its stored name as the find sees it.
    await more('Model Properties');
    await screen.findByRole('dialog', { name: /Archisurance/ });
    // The bar is inert under the sheet: the dialog opens as `⋯` would open it.
    act(() => {
      openFindReplace('touch-model:' + MODEL);
    });
    const dialog = await screen.findByRole('dialog', { name: 'Find/Replace' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Find:' }), {
      target: { value: 'Archi' },
    });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Replace With:' }), {
      target: { value: 'Patron' },
    });
    // Replace on a sheet that no find showed finds on from it, and renames nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
    expect(await screen.findByRole('dialog', { name: /Client/ })).toBeTruthy();
    expect(asked).toEqual([MODEL]);
    expect(sent).toHaveLength(0);
  });

  it('says that the object of an issue left the model, instead of showing it', async () => {
    withRole('editor');
    // The element of the possible duplicate "phone" is gone.
    server.use(
      http.get('*/api/models/:modelId/concepts/1536', () =>
        HttpResponse.json({ message: 'Not found' }, { status: 404 }),
      ),
    );
    await showLayered();
    await more('Validate Model');
    const sheet = await screen.findByRole('dialog', { name: 'Validator' });
    const warnings = await within(sheet).findByRole('list', { name: /^Warnings/ });
    const phone = within(warnings).getAllByRole('button', { name: /phone/ })[0];
    if (phone === undefined) {
      throw new Error('No issue of phone.');
    }
    fireEvent.click(phone);
    expect(
      await within(sheet).findByText('The object of this issue is no longer in the model.'),
    ).toBeTruthy();
  });

  it('opens the Properties Manager from `⋯`', async () => {
    withRole('editor');
    // The keys of the model with their use, which the manager reads when it opens.
    server.use(
      http.get('*/api/models/:modelId/property-key-usage', () =>
        HttpResponse.json({ items: [{ key: 'Cost', count: 2 }] }),
      ),
    );
    await showLayered();
    await more('Properties Manager…');
    const manager = await screen.findByRole('dialog', { name: 'Properties Manager' });
    expect(await within(manager).findByDisplayValue('Cost')).toBeTruthy();
  });
});
