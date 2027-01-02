// @vitest-environment happy-dom
// The Validator panel (iteration 16) over the recorded validation of Archisurance: the selected
// issue's object and explanation as the workbench's selection and hint, Reveal Object for a
// concept, a view, and a component, an object that is gone, and the OK, error, and changed states.
// Archi's texts of every issue and the categories with their counts and sort are tested with
// `@webarchi/editing`. The remaining cases of Archi's AbstractIssueTypeTests (the hint's title is
// the issue's name, its content the explanation) are translated here.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UndoRedo } from '../src/editing/EditingControls.tsx';
import { addressable } from '../src/model/idRepair.ts';
import { withChangedId } from '../src/model/selected.ts';
import { HintsPanel } from '../src/workbench/hints/HintsPanel.tsx';
import { RULE_ORDER, enabledRules, setEnabledRules } from '../src/model/validatorRules.ts';
import { requestValidation } from '../src/model/validation.ts';
import { ValidatorPanel } from '../src/workbench/validator/ValidatorPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
  type ShownPanel,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { validation } from './fixtures/validation.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
});

/** The element, which a test expects to be there. */
function present<T>(element: T | undefined): T {
  if (element === undefined) {
    throw new Error('The row is missing');
  }
  return element;
}

function Revealed() {
  const { revealed } = useWorkbench();
  return <output aria-label="revealed">{revealed?.id ?? ''}</output>;
}

/** Selects another object, as the model tree or a view would. */
function SelectOther() {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select({ id: '521', kind: 'element', type: 'BusinessRole', label: 'Customer' });
      }}
    >
      Select Customer
    </button>
  );
}

function renderPanel() {
  const openView = vi.fn<(view: OpenView) => void>();
  const showPanel = vi.fn<(panel: ShownPanel) => void>();
  const rendered = renderWithProviders(
    <WorkbenchProvider
      access={OWNER}
      modelId={fixtures.MODEL_ID}
      openView={openView}
      showPanel={showPanel}
    >
      <ValidatorPanel />
      <HintsPanel />
      <Revealed />
      <SelectOther />
    </WorkbenchProvider>,
  );
  return { ...rendered, openView, showPanel };
}

const grid = () => screen.findByRole('treegrid', { name: 'Issues' });
const row = async (text: string) =>
  within(await grid()).findByRole('row', { name: (name) => name.includes(text) });

describe('the Validator panel', () => {
  it('validates when it opens, and shows the categories and their issues', async () => {
    renderPanel();
    expect((await row('Warnings (8 items)')).getAttribute('aria-expanded')).toBe('true');
    expect((await row('Advice (64 items)')).getAttribute('aria-level')).toBe('1');
    expect(within(await grid()).queryByRole('row', { name: /Errors/ })).toBeNull();
    expect(await screen.findByText(/^Archisurance: validated at/)).toBeDefined();
    const duplicates = within(await grid()).getAllByRole('row', { name: /Possible duplicate/ });
    expect(duplicates).toHaveLength(8);
    expect(duplicates[0]?.textContent).toMatch(
      "The name 'phone' is used more than once for the type 'Business Interface'.",
    );
  });

  it('collapses a category, and moves through the rows with the keys', async () => {
    renderPanel();
    const warnings = await row('Warnings (8 items)');
    fireEvent.click(warnings);
    fireEvent.keyDown(warnings, { key: 'ArrowLeft' });
    await waitFor(() => {
      expect(warnings.getAttribute('aria-expanded')).toBe('false');
    });
    expect(within(await grid()).queryAllByRole('row', { name: /Possible duplicate/ })).toHaveLength(
      0,
    );
    fireEvent.keyDown(warnings, { key: 'ArrowRight' });
    fireEvent.keyDown(warnings, { key: 'ArrowDown' });
    await waitFor(() => {
      const [first] = within(screen.getByRole('treegrid')).getAllByRole('row', {
        name: /Possible duplicate/,
      });
      expect(first?.getAttribute('aria-selected')).toBe('true');
    });
  });

  it("selects an issue's object, with the issue's explanation as its hint", async () => {
    renderPanel();
    const [first] = within(await grid()).getAllByRole('row', { name: /Possible duplicate/ });
    fireEvent.click(present(first));
    const hint = await screen.findByRole('article', { name: /Possible duplicate/ });
    expect(hint.textContent).toMatch(
      'Although duplicate names for the same type of element are permitted, this may indicate that an element is a duplicate.',
    );
  });

  it('sorts by a column', async () => {
    renderPanel();
    const header = within(await grid()).getByRole('button', { name: 'Object' });
    fireEvent.click(header);
    await waitFor(() => {
      expect(header.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
    });
    fireEvent.click(header);
    await waitFor(() => {
      expect(header.closest('th')?.getAttribute('aria-sort')).toBe('descending');
    });
  });

  it('reveals a concept in the model tree, and says so when it is gone', async () => {
    server.use(
      http.get('*/api/models/:modelId/tree-path/1536', () =>
        HttpResponse.json({ id: '1536', kind: 'element', path: ['8c90fdfa'] }),
      ),
    );
    const { showPanel } = renderPanel();
    const [phone, , lan] = within(await grid()).getAllByRole('row', { name: /Possible duplicate/ });
    fireEvent.doubleClick(present(phone));
    await waitFor(() => {
      expect(screen.getByLabelText('revealed').textContent).toMatch('1536');
    });
    expect(showPanel).toHaveBeenCalledWith('tree');

    // The fixtures have no tree path of the LAN node: it is gone.
    fireEvent.doubleClick(present(lan));
    expect(
      await screen.findByText('The object of this issue is no longer in the model.'),
    ).toBeDefined();
  });

  it('opens the view of a component and selects the component', async () => {
    const { openView } = renderPanel();
    // The CICS nested in the Layered View, whose content the fixtures hold.
    const nested = validation.issues.filter(
      (issue) => issue.check === 'nesting' && issue.object.name === 'CICS',
    );
    const expected = nested.find((issue) => issue.view?.id === '4056');
    const cics = within(await grid()).getAllByRole('row', {
      name: /'CICS' is nested inside of 'Mainframe'/,
    })[expected === undefined ? -1 : nested.indexOf(expected)];
    fireEvent.click(present(cics));
    fireEvent.keyDown(present(cics), { key: 'Enter' });
    await waitFor(() => {
      expect(openView).toHaveBeenCalledWith({
        id: expected?.view?.id,
        label: expected?.view?.label,
        select: expected?.object.id,
      });
    });
  });

  it('shows OK when nothing is found', async () => {
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, issues: [] }),
      ),
    );
    renderPanel();
    const ok = await row('OK');
    expect(ok.textContent).toMatch('Everything is OK');
  });

  it('says when the model could not be validated', async () => {
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json(
          {
            statusCode: 503,
            message: 'The relationship rules are not loaded',
            code: 'MetamodelUnavailable',
          },
          { status: 503 },
        ),
      ),
    );
    renderPanel();
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /^The model could not be validated/,
    );
  });

  it('marks the result when the model changed since, also by another edit of the same kind', async () => {
    const renamedAt = (at: string) => ({ by: 'urn:user', at, operation: 'rename' });
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, lastChange: renamedAt('2026-10-17T11:00:00.000Z') }),
      ),
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () =>
        HttpResponse.json({
          ...fixtures.model,
          lastChange: renamedAt('2026-10-17T12:00:00.000Z'),
        }),
      ),
    );
    renderPanel();
    expect(await screen.findByText('The model has changed since.')).toBeDefined();
  });
});

describe('the rules to check (ValidatorPreferencePage)', () => {
  afterEach(() => {
    setEnabledRules(RULE_ORDER);
    window.localStorage.removeItem('webarchi.validator.rules');
  });

  it('has every rule on by default, and keeps the rules that are off for this browser', () => {
    expect(enabledRules()).toEqual([
      'invalidRelations',
      'unusedElements',
      'unusedRelations',
      'emptyViews',
      'viewpoint',
      'nesting',
      'duplicateElements',
      'junctions',
    ]);
    setEnabledRules(['nesting', 'emptyViews']);
    expect(enabledRules()).toEqual(['emptyViews', 'nesting']);
    expect(JSON.parse(window.localStorage.getItem('webarchi.validator.rules') ?? '{}')).toEqual({
      off: [
        'invalidRelations',
        'unusedElements',
        'unusedRelations',
        'viewpoint',
        'duplicateElements',
        'junctions',
      ],
    });
  });

  it('asks only for the rules that are on, after OK in Preferences...', async () => {
    const asked: string[][] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/validation')) {
        asked.push(url.searchParams.getAll('checks'));
      }
    });
    renderPanel();
    await row('Warnings (8 items)');
    fireEvent.click(screen.getByRole('button', { name: 'Preferences...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Validator' });
    const group = within(dialog).getByRole('group', { name: 'Rules to check' });
    expect(
      within(group)
        .getAllByRole('checkbox')
        .map((box) => box.closest('label')?.textContent),
    ).toEqual([
      'Empty views',
      'Invalid relations',
      'Invalid nested elements',
      'Unused elements',
      'Unused relations',
      'Invalid elements in viewpoints',
      'Possible duplicate elements',
      'Relations to Junctions',
    ]);
    fireEvent.click(within(group).getByRole('checkbox', { name: 'Invalid nested elements' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    // The rules apply to the next validation, as in Archi.
    expect(await row('Advice (64 items)')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await waitFor(() => {
      expect(
        within(screen.getByRole('treegrid')).queryByRole('row', { name: /Advice/ }),
      ).toBeNull();
    });
    expect(asked.at(-1)).toEqual([
      'invalidRelations',
      'unusedElements',
      'unusedRelations',
      'emptyViews',
      'viewpoint',
      'duplicateElements',
      'junctions',
    ]);
    server.events.removeAllListeners();
  });

  it('restores the defaults, and says so when every rule is off', async () => {
    setEnabledRules([]);
    renderPanel();
    expect(
      await screen.findByText(
        'Every rule is off, so nothing is checked and no IDs to repair are listed. Turn rules on with Preferences...',
      ),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Preferences...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Validator' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore Defaults' }));
    expect(
      within(dialog)
        .getAllByRole('checkbox')
        .every((box) => (box as HTMLInputElement).checked),
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    expect(await row('Warnings (8 items)')).toBeDefined();
  });
});

describe('the review fixes of Codex', () => {
  it('starts a validation again that was under way when it is asked for again', async () => {
    let calls = 0;
    let release: (() => void) | undefined;
    server.use(
      http.get('*/api/models/:modelId/validation', async () => {
        calls += 1;
        if (calls === 1) {
          // The first answer is late, and from before an edit: one issue only.
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return HttpResponse.json({ ...validation, issues: validation.issues.slice(0, 1) });
        }
        return HttpResponse.json(validation);
      }),
    );
    const { client } = renderPanel();
    await waitFor(() => {
      expect(calls).toBe(1);
    });
    const again = requestValidation(client, fixtures.MODEL_ID);
    await waitFor(() => {
      expect(calls).toBe(2);
    });
    release?.();
    await again;
    // The answer is the new request's, not the late one's.
    expect(await row('Warnings (8 items)')).toBeDefined();
    expect(await row('Advice (64 items)')).toBeDefined();
  });

  it("shows the selected issue's explanation after something else was selected", async () => {
    renderPanel();
    const [first] = within(await grid()).getAllByRole('row', { name: /Possible duplicate/ });
    fireEvent.click(present(first));
    await screen.findByRole('article', { name: /Possible duplicate/ });
    fireEvent.click(screen.getByRole('button', { name: 'Select Customer' }));
    await waitFor(() => {
      expect(screen.queryByRole('article', { name: /Possible duplicate/ })).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show Explanation Hint' }));
    expect(await screen.findByRole('article', { name: /Possible duplicate/ })).toBeDefined();
  });

  it('focuses the row of an object whose ID has a quote or a backslash', async () => {
    const odd = 'actor"1\\x';
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({
          ...validation,
          issues: [
            {
              check: 'unusedElements',
              level: 'warning',
              object: {
                id: odd,
                kind: 'element',
                type: 'BusinessActor',
                name: 'Odd',
                label: 'Odd',
              },
            },
          ],
        }),
      ),
    );
    renderPanel();
    const warnings = await row('Warnings (1 item)');
    fireEvent.click(warnings);
    fireEvent.keyDown(warnings, { key: 'ArrowDown' });
    const issue = await row("'Odd' is not used in a View");
    await waitFor(() => {
      expect(issue.getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(issue);
    });
  });
});

describe('the objects whose ID no new object may have (#459)', () => {
  /** An ID of 250 characters, which no address takes: only its version reaches the object. */
  const LONG = `long-${'x'.repeat(245)}`;
  const entries = [
    {
      kind: 'concept',
      id: LONG,
      type: 'BusinessActor',
      name: 'Long Actor',
      problem: 'TooLong',
      version: 'v-long',
    },
    {
      kind: 'view',
      id: 'a view',
      type: 'ArchimateDiagramModel',
      name: '',
      problem: 'WhiteSpace',
      version: 'v-view',
    },
  ] as const;

  /** Answers the validation with the entries until the repair, and every operation as made. */
  function repairRoutes() {
    const sent: OperationRequest[] = [];
    const reads: string[] = [];
    let repaired = false;
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, invalidIds: repaired ? entries.slice(1) : entries }),
      ),
      http.get('*/api/models/:modelId/concepts/:id', ({ params }) => {
        reads.push(String(params.id));
        return HttpResponse.json({}, { status: 404 });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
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
    return { sent, reads };
  }

  function renderWithUndo(access = OWNER) {
    renderWithProviders(
      <WorkbenchProvider access={access} modelId={fixtures.MODEL_ID}>
        <UndoRedo />
        <ValidatorPanel />
      </WorkbenchProvider>,
    );
  }

  it('lists them beside the issues, and repairs one with a new ID that Undo gives back', async () => {
    const { sent, reads } = repairRoutes();
    renderWithUndo();
    const list = await screen.findByRole('region', { name: 'IDs to repair' });
    // A long ID is shortened after 60 characters, with its count, beside the object's name; an
    // object without a name shows its ID.
    expect(within(list).getByText('Long Actor')).toBeDefined();
    expect(list.textContent).toContain(
      `ID ${LONG.slice(0, 60)}… (250 characters) The ID has more than 200 characters, which no address takes.`,
    );
    expect(within(list).getByText('ID a view')).toBeDefined();
    expect(list.textContent).toContain('The ID holds white space, which a file reads as two IDs.');
    // The issues of Archi's checks stay in their tree.
    expect(await row('Warnings (8 items)')).toBeDefined();

    fireEvent.click(within(list).getByRole('button', { name: 'New ID for Long Actor' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const [repair] = sent;
    const newId = repair?.operation.type === 'changeId' ? repair.operation.id : '';
    // A new ID as Archi makes one (UUIDFactory.createID).
    expect(newId).toMatch(/^id-[0-9a-f]{32}$/);
    expect(repair?.operation).toEqual({
      type: 'changeId',
      target: { kind: 'concept', id: LONG },
      id: newId,
      expected: 'v-long',
    });
    // The object is reached by the version of the validation, not read by an address.
    expect(reads).toEqual([]);
    // The validation is read again, and shows what is left.
    await waitFor(() => {
      expect(within(list).queryByText('Long Actor')).toBeNull();
    });
    expect(within(list).getByText('ID a view')).toBeDefined();

    fireEvent.click(await screen.findByRole('button', { name: 'Undo New ID' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toEqual({
      type: 'changeId',
      target: { kind: 'concept', id: newId },
      id: LONG,
      expected: 'v-new',
      restore: true,
    });
  });

  it('shows them to a reader without the repair, and when no issue is found', async () => {
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({ ...validation, issues: [], invalidIds: entries }),
      ),
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
      ),
    );
    renderWithUndo({ role: 'reader', manage: false });
    const list = await screen.findByRole('region', { name: 'IDs to repair' });
    expect(within(list).getByText('Long Actor')).toBeDefined();
    expect(within(list).queryByRole('button')).toBeNull();
    // OK speaks of the checks only, not of the IDs listed above it.
    expect(await row('The checks find nothing else.')).toBeDefined();
    expect(screen.queryByText('Everything is OK')).toBeNull();
  });

  it('counts the characters of a long ID in code points, and never cuts one', async () => {
    // 70 characters outside the Basic Multilingual Plane: 140 UTF-16 code units.
    const wide = '\u{1F600}'.repeat(70);
    server.use(
      http.get('*/api/models/:modelId/validation', () =>
        HttpResponse.json({
          ...validation,
          invalidIds: [{ ...entries[1], id: wide, problem: 'TooLong' }],
        }),
      ),
    );
    renderWithUndo();
    const list = await screen.findByRole('region', { name: 'IDs to repair' });
    expect(
      within(list).getByText(`ID ${'\u{1F600}'.repeat(60)}… (70 characters)`, { exact: false }),
    ).toBeDefined();
  });

  it('waits with New ID while a repair is under way', async () => {
    repairRoutes();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post('*/api/models/:modelId/operations', async () => {
        await gate;
        return HttpResponse.json({ code: 'ConflictingChange', message: 'test' }, { status: 409 });
      }),
    );
    renderWithUndo();
    const list = await screen.findByRole('region', { name: 'IDs to repair' });
    const button = within(list).getByRole('button', { name: 'New ID for Long Actor' });
    fireEvent.click(button);
    // A second press would send the same version again, which the operation refuses.
    await waitFor(() => {
      expect(button.hasAttribute('disabled')).toBe(true);
    });
    expect(
      within(list).getByRole('button', { name: 'New ID for ID a view' }).hasAttribute('disabled'),
    ).toBe(true);
    release();
    await waitFor(() => {
      expect(
        within(list)
          .getByRole('button', { name: 'New ID for Long Actor' })
          .hasAttribute('disabled'),
      ).toBe(false);
    });
  });

  it('validates again after a refused repair, so that a retry sends the version of now', async () => {
    const sent: OperationRequest[] = [];
    let version = 'v-long';
    let validations = 0;
    server.use(
      http.get('*/api/models/:modelId/validation', () => {
        validations += 1;
        return HttpResponse.json({
          ...validation,
          invalidIds: [{ ...entries[0], version }],
        });
      }),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        // Someone else changed the object since the validation.
        version = 'v-later';
        return HttpResponse.json(
          { code: 'ConflictingChange', message: 'changed since it was read' },
          { status: 409 },
        );
      }),
    );
    renderWithUndo();
    const list = await screen.findByRole('region', { name: 'IDs to repair' });
    fireEvent.click(within(list).getByRole('button', { name: 'New ID for Long Actor' }));
    await waitFor(() => {
      expect(validations).toBe(2);
    });
    await waitFor(() => {
      expect(
        within(list)
          .getByRole('button', { name: 'New ID for Long Actor' })
          .hasAttribute('disabled'),
      ).toBe(false);
    });
    fireEvent.click(within(list).getByRole('button', { name: 'New ID for Long Actor' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(
      sent.map(({ operation }) => (operation.type === 'changeId' ? operation.expected : '')),
    ).toEqual(['v-long', 'v-later']);
  });
});

describe('what follows an ID that this client changed (#459)', () => {
  const change = (kind: string, from: string, to: string) => ({ kind, from, to });

  it('names the objects whose view can be opened by its address', () => {
    expect(addressable('a view')).toBe(true);
    expect(addressable('id-1')).toBe(true);
    expect(addressable('.')).toBe(false);
    expect(addressable('..')).toBe(false);
    expect(addressable('a\uD800b')).toBe(false);
    expect(addressable('x'.repeat(201))).toBe(false);
    // White space hides no other problem behind it.
    expect(addressable(`a ${'x'.repeat(200)}`)).toBe(false);
  });

  it('gives a selected object, or its view or component, the new ID, and leaves the rest', () => {
    const element = { id: 'a b', kind: 'element', type: 'BusinessActor', label: 'A' } as const;
    expect(withChangedId(element, change('concept', 'a b', 'id-1'))).toEqual({
      ...element,
      id: 'id-1',
    });
    // The same ID of another kind of object is another object.
    expect(withChangedId(element, change('view', 'a b', 'id-1'))).toBe(element);
    const figure = { ...element, component: { viewId: 'v w', id: 'c d' } };
    expect(withChangedId(figure, change('view', 'v w', 'id-2'))).toEqual({
      ...figure,
      component: { viewId: 'id-2', id: 'c d' },
    });
    expect(withChangedId(figure, change('component', 'c d', 'id-3'))).toEqual({
      ...figure,
      component: { viewId: 'v w', id: 'id-3' },
    });
    const view = { id: 'v w', kind: 'view', type: 'ArchimateDiagramModel', label: 'V' } as const;
    expect(withChangedId(view, change('view', 'v w', 'id-4')).id).toBe('id-4');
    expect(withChangedId(view, change('folder', 'v w', 'id-4'))).toBe(view);
  });
});
