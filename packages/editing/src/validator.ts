// The wording of the Validator's issues and its categories (iteration 16), for any shell: the
// app-api validates (GET /api/models/:modelId/validation) and answers the facts of every issue;
// this words them with Archi's texts of `@webarchi/texts`, rebuilt after the label provider of
// Archi's Validator view:
//   com.archimatetool.hammer/src/com/archimatetool/hammer/validation/checkers/*Checker.java
//     (the names, descriptions, and explanations, through NLS.bind)
//   com.archimatetool.hammer/src/com/archimatetool/hammer/view/ValidatorViewer.java
//     (the columns, "name (n items)", and the sort of a column by its text)
//   com.archimatetool.hammer/src/com/archimatetool/hammer/validation/issues/OKType.java
// The shell brings the translate function (the web app's i18next, or `translator` of the texts);
// it interpolates without escaping, and the values of an explanation, which is HTML, are escaped
// here.

import type { IssueObject, ValidationIssue, ValidationResponse } from '@webarchi/app-api-client';
import { defaultName, issueCategories } from '@webarchi/core';
import { escapeHtml, type Translate } from '@webarchi/texts';

export type IssueLevel = ValidationIssue['level'];

export interface IssueTexts {
  readonly name: string;
  readonly description: string;
  /** HTML of `<p>` and `<b>` only; the values in it are escaped. */
  readonly explanation: string;
}

/** The values of an explanation, escaped for its HTML. */
const escaped = (values: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [name, escapeHtml(value)]));

/** Archi's default name of a class (ArchiLabelProvider.getDefaultName). */
const typeName = (type: string) => defaultName(type) || type;

export function issueTexts(issue: ValidationIssue, t: Translate): IssueTexts {
  const { object } = issue;
  switch (issue.check) {
    case 'invalidRelations': {
      const source = issue.source?.label ?? '';
      const target = issue.target?.label ?? '';
      const values = {
        type: typeName(object.type),
        sourceType: typeName(issue.source?.type ?? ''),
        targetType: typeName(issue.target?.type ?? ''),
      };
      return {
        name: t('validator.issues.invalidRelations.name'),
        description: t('validator.issues.invalidRelations.description', {
          ...values,
          source,
          target,
        }),
        explanation: t('validator.issues.invalidRelations.explanation', escaped(values)),
      };
    }
    case 'viewpoint': {
      const viewpoint = issue.viewpoint?.name ?? '';
      return {
        name: t('validator.issues.viewpoint.name'),
        description: t('validator.issues.viewpoint.description', {
          name: object.label,
          view: issue.view?.name ?? '',
          viewpoint,
        }),
        explanation: t(
          'validator.issues.viewpoint.explanation',
          escaped({
            type: typeName(object.type),
            viewpoint,
            kind: t('validator.issues.viewpoint.element'),
          }),
        ),
      };
    }
    case 'nesting':
      return {
        name: t('validator.issues.nesting.name'),
        description: t('validator.issues.nesting.description', {
          name: object.name,
          parent: issue.parent?.name ?? '',
        }),
        explanation: t('validator.issues.nesting.explanation'),
      };
    case 'duplicateElements':
      return {
        name: t('validator.issues.duplicateElements.name'),
        description: t('validator.issues.duplicateElements.description', {
          name: object.name,
          type: typeName(object.type),
        }),
        explanation: t('validator.issues.duplicateElements.explanation'),
      };
    case 'unusedElements':
    case 'unusedRelations':
    case 'emptyViews':
    case 'junctions':
      return {
        name: t(`validator.issues.${issue.check}.name`),
        description: t(`validator.issues.${issue.check}.description`, { name: object.label }),
        explanation: t(
          `validator.issues.${issue.check}.explanation`,
          escaped({ name: object.label }),
        ),
      };
  }
}

/** The text of a category row: "Errors (3 items)". */
export function categoryText(level: IssueLevel, count: number, t: Translate): string {
  return t('validator.category', {
    name: t(`validator.categories.${level}`),
    count,
    unit: count === 1 ? t('validator.item') : t('validator.items'),
  });
}

export type IssueColumn = 'type' | 'description' | 'object';

/** An issue as the Validator's tree shows it. */
export interface IssueRow {
  readonly key: string;
  readonly issue: ValidationIssue;
  readonly texts: IssueTexts;
}

/** A category of the tree with its issues, in the order of the sort. */
export interface CategoryRows {
  readonly level: IssueLevel;
  readonly text: string;
  readonly issues: readonly IssueRow[];
}

export interface IssueSort {
  readonly column: IssueColumn;
  readonly descending: boolean;
}

const collator = new Intl.Collator('en');

const columnText = (row: IssueRow, column: IssueColumn) =>
  column === 'type'
    ? row.texts.name
    : column === 'description'
      ? row.texts.description
      : row.issue.object.label;

/**
 * The categories of a validation in Archi's order, each only with issues, and their issues in the
 * order of the app-api or, when sorted, by the text of a column (ValidatorViewer's sorter, which
 * leaves the categories in their order).
 */
export function categoryRows(
  validation: ValidationResponse,
  sort: IssueSort | undefined,
  t: Translate,
): CategoryRows[] {
  return issueCategories(validation.issues).map((category) => {
    // A key of the check and the object, which an issue has once, so that a selection keeps to
    // its issue in another result.
    const issues: IssueRow[] = category.issues.map((issue) => ({
      key: `${issue.check}:${issue.object.id}`,
      issue: issue,
      texts: issueTexts(issue as ValidationIssue, t),
    }));
    if (sort !== undefined) {
      issues.sort((a, b) => {
        const order = collator.compare(columnText(a, sort.column), columnText(b, sort.column));
        return sort.descending ? -order : order;
      });
    }
    return {
      level: category.level,
      text: categoryText(category.level, issues.length, t),
      issues,
    };
  });
}

/** Where an issue's object is: in the model tree, a view, or a view and a component in it. */
export type IssuePlace =
  | { readonly kind: 'tree'; readonly id: string }
  | { readonly kind: 'view'; readonly viewId: string; readonly label: string }
  | {
      readonly kind: 'component';
      readonly viewId: string;
      readonly label: string;
      readonly componentId: string;
    };

/** Where Reveal Object shows an issue's object (ValidatorView.selectObjects). */
export function placeOf(issue: ValidationIssue): IssuePlace {
  const { object } = issue;
  if (object.kind === 'view') {
    return { kind: 'view', viewId: object.id, label: object.label };
  }
  if (object.kind === 'component' && issue.view !== undefined) {
    return {
      kind: 'component',
      viewId: issue.view.id,
      label: issue.view.label,
      componentId: object.id,
    };
  }
  return { kind: 'tree', id: object.id };
}

/** The kind of the workbench's selection for an issue's object: a component shows its element. */
export function selectedKind(object: IssueObject): 'element' | 'relationship' | 'view' {
  return object.kind === 'component' ? 'element' : object.kind;
}
