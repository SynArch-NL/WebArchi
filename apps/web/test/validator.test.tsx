// @vitest-environment happy-dom
// The Validator panel (iteration 16): Archi's texts of every issue, the categories with their
// counts and sort (ValidatorViewer), the panel over the recorded validation of Archisurance, the
// selected issue's object and explanation as the workbench's selection and hint, Reveal Object
// for a concept, a view, and a component, an object that is gone, and the OK, error, and changed
// states. The remaining cases of Archi's AbstractIssueTypeTests (the hint's title is the issue's
// name, its content the explanation) and the category tests (the names) are translated here.

import type { ValidationIssue, ValidationResponse } from '@webarchi/app-api-client';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';

import { HintsPanel } from '../src/workbench/hints/HintsPanel.tsx';
import { RULE_ORDER, enabledRules, setEnabledRules } from '../src/workbench/validator/rules.ts';
import {
  categoryRows,
  issueTexts,
  placeOf,
  requestValidation,
} from '../src/workbench/validator/validation.ts';
import { ValidatorPanel } from '../src/workbench/validator/ValidatorPanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
  type ShownPanel,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { validation } from './fixtures/validation.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
});

const t = i18next.t.bind(i18next);

const object = (
  kind: 'element' | 'relationship' | 'view' | 'component',
  type: string,
  name: string,
) => ({
  id: `${kind}-${name}`,
  kind,
  type,
  name,
  label: name === '' ? type : name,
});

/** One issue of every check, with the facts that the app-api answers. */
const ISSUES: Record<ValidationIssue['check'], ValidationIssue> = {
  invalidRelations: {
    check: 'invalidRelations',
    level: 'error',
    object: object('relationship', 'AssignmentRelationship', ''),
    source: object('element', 'BusinessActor', 'Client'),
    target: object('element', 'Node', 'Mainframe'),
  },
  unusedElements: {
    check: 'unusedElements',
    level: 'warning',
    object: object('element', 'BusinessActor', 'Client'),
  },
  unusedRelations: {
    check: 'unusedRelations',
    level: 'warning',
    object: object('relationship', 'FlowRelationship', 'flow'),
  },
  emptyViews: {
    check: 'emptyViews',
    level: 'advice',
    object: object('view', 'ArchimateDiagramModel', 'Empty'),
  },
  viewpoint: {
    check: 'viewpoint',
    level: 'warning',
    object: { ...object('component', 'Node', 'Mainframe'), conceptId: 'node' },
    view: object('view', 'ArchimateDiagramModel', 'Organisation'),
    viewpoint: { id: 'organization', name: 'Organization' },
  },
  nesting: {
    check: 'nesting',
    level: 'advice',
    object: { ...object('component', 'BusinessRole', 'Insurant'), conceptId: 'role' },
    view: object('view', 'ArchimateDiagramModel', 'Actors'),
    parent: { ...object('component', 'BusinessActor', 'Client'), conceptId: 'actor' },
  },
  duplicateElements: {
    check: 'duplicateElements',
    level: 'warning',
    object: object('element', 'Node', 'LAN'),
  },
  junctions: { check: 'junctions', level: 'error', object: object('element', 'Junction', '') },
};

describe("the texts of the issues (Archi's checkers)", () => {
  it('words every check with its facts', () => {
    const texts = Object.fromEntries(
      Object.entries(ISSUES).map(([check, issue]) => [check, issueTexts(issue, t)]),
    );
    expect(texts.invalidRelations).toEqual({
      name: 'Illegal relation',
      description: "Assignment relation is not allowed between 'Client' and 'Mainframe'",
      explanation:
        '<p>The <b>Assignment relation</b> type is not allowed between the <b>Business Actor</b> and <b>Node</b> concepts.</p><p>Delete this relation and use a valid relation instead.</p>',
    });
    expect(texts.unusedElements?.description).toBe("'Client' is not used in a View");
    expect(texts.unusedRelations?.name).toBe('Unused Relation');
    expect(texts.emptyViews?.description).toBe("'Empty' is empty");
    expect(texts.viewpoint?.description).toBe(
      "'Mainframe' does not belong in 'Organisation' (Organization Viewpoint)",
    );
    expect(texts.viewpoint?.explanation).toBe(
      '<p>The <b>Node</b> concept does not belong in the <b>Organization</b> Viewpoint.</p><p>Either change the Viewpoint or remove the element from the View.</p>',
    );
    expect(texts.nesting?.description).toBe(
      "'Insurant' is nested inside of 'Client' but there is a non-nesting relationship between them or no relationship.",
    );
    expect(texts.duplicateElements?.description).toBe(
      "The name 'LAN' is used more than once for the type 'Node'.",
    );
    expect(texts.junctions).toMatchObject({
      name: 'Junction relationships',
      description: "'Junction' has different relationship types",
    });
  });

  it('escapes the values of an explanation, which is HTML', () => {
    const issue: ValidationIssue = {
      check: 'unusedElements',
      level: 'warning',
      object: object('element', 'BusinessActor', '<i>x</i> & y'),
    };
    const texts = issueTexts(issue, t);
    expect(texts.description).toBe("'<i>x</i> & y' is not used in a View");
    expect(texts.explanation).not.toContain('<i>');
    expect(texts.explanation).toContain('&lt;i&gt;x&lt;&#x2F;i&gt; &amp; y');
  });
});

describe('the categories (ValidatorViewer)', () => {
  const all: ValidationResponse = {
    checks: [],
    validatedAt: '2026-10-17T10:00:00.000Z',
    issues: [
      ISSUES.invalidRelations,
      ISSUES.unusedElements,
      ISSUES.duplicateElements,
      ISSUES.nesting,
    ],
  };

  it('lists Errors, Warnings, and Advice with their counts, only with issues', () => {
    expect(categoryRows(all, undefined, t).map((category) => category.text)).toEqual([
      'Errors (1 item)',
      'Warnings (2 items)',
      'Advice (1 item)',
    ]);
    expect(categoryRows({ ...all, issues: [] }, undefined, t)).toEqual([]);
  });

  it('sorts the issues of every category by the text of a column, the categories staying', () => {
    const warnings = (descending: boolean) =>
      categoryRows(all, { column: 'object', descending }, t)[1]?.issues.map(
        (row) => row.issue.object.label,
      );
    expect(warnings(false)).toEqual(['Client', 'LAN']);
    expect(warnings(true)).toEqual(['LAN', 'Client']);
    expect(categoryRows(all, { column: 'type', descending: true }, t).map((c) => c.level)).toEqual([
      'error',
      'warning',
      'advice',
    ]);
  });

  it('reveals a concept in the tree, a view as a view, and a component in its view', () => {
    expect(placeOf(ISSUES.unusedElements)).toEqual({ kind: 'tree', id: 'element-Client' });
    expect(placeOf(ISSUES.emptyViews)).toEqual({
      kind: 'view',
      viewId: 'view-Empty',
      label: 'Empty',
    });
    expect(placeOf(ISSUES.nesting)).toEqual({
      kind: 'component',
      viewId: 'view-Actors',
      label: 'Actors',
      componentId: 'component-Insurant',
    });
  });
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
    <WorkbenchProvider modelId={fixtures.MODEL_ID} openView={openView} showPanel={showPanel}>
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
  within(await grid()).findByRole('row', { name: new RegExp(text.replace(/[()]/g, '\\$&')) });

describe('the Validator panel', { timeout: 20_000 }, () => {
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

  it('marks the result when the model changed since', async () => {
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}`, () =>
        HttpResponse.json({
          ...fixtures.model,
          lastChange: { by: 'urn:user', at: '2026-10-17T12:00:00.000Z', operation: 'rename' },
        }),
      ),
    );
    renderPanel();
    expect(await screen.findByText('The model has changed since.')).toBeDefined();
  });
});

describe('the rules to check (ValidatorPreferencePage)', { timeout: 20_000 }, () => {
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
        'Every rule is off, so nothing is checked. Turn rules on with Preferences...',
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

describe('the review fixes of Codex', { timeout: 20_000 }, () => {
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
