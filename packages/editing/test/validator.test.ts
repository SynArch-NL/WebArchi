// The wording of the Validator (validator.ts): Archi's texts of every issue with its facts, the
// escaping of an explanation's values, the categories with their counts and the sort of a column
// (ValidatorViewer), and where Reveal Object shows an issue's object, on the catalogue of
// `@webarchi/texts` with its plain translator. Archi's category tests (the names) are translated
// here.

import type { ValidationIssue, ValidationResponse } from '@webarchi/app-api-client';
import { en, translator } from '@webarchi/texts';
import { describe, expect, it } from 'vitest';

import { categoryRows, issueTexts, placeOf } from '../src/validator.ts';

const t = translator(en);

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
    invalidIds: [],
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
