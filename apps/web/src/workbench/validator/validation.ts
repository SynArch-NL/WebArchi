// The Validator's read and its texts (iteration 16). The app-api validates (GET .../validation)
// and answers the facts of every issue; this module asks for it when the user validates, and words
// the issues with Archi's messages, rebuilt after the label provider of Archi's Validator view:
//   com.archimatetool.hammer/src/com/archimatetool/hammer/validation/checkers/*Checker.java
//     (the names, descriptions, and explanations, through NLS.bind)
//   com.archimatetool.hammer/src/com/archimatetool/hammer/view/ValidatorViewer.java
//     (the columns, "name (n items)", and the sort of a column by its text)
//   com.archimatetool.hammer/src/com/archimatetool/hammer/validation/issues/OKType.java
//
// The validation's query is not under the model's queries: an edit marks those stale and reads
// them again, and Archi validates only when asked.

import type {
  IssueObject,
  ValidationCheckName,
  ValidationIssue,
  ValidationResponse,
} from '@webarchi/app-api-client';
import { expectData } from '@webarchi/app-api-client';
import { defaultName, issueCategories } from '@webarchi/core';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';

import { api, readAgain } from '../../api/queries.ts';

export type IssueLevel = ValidationIssue['level'];

export const validationKey = (modelId: string) => ['validation', modelId] as const;

/**
 * The validation of a model, with the checks that `checks` answers when it runs: it stays until
 * the next Validate, as Archi's results do.
 */
export const validationQuery = (modelId: string, checks: () => readonly ValidationCheckName[]) =>
  queryOptions({
    queryKey: validationKey(modelId),
    queryFn: ({ signal }) =>
      expectData(
        api.GET('/api/models/{modelId}/validation', {
          params: { path: { modelId }, query: { checks: [...checks()] } },
          signal,
        }),
      ),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });

/**
 * Validates the model again: the panel reads it now, or when it opens. A validation under way began
 * before the request, and may not see an edit or a change of the rules since, so it is cancelled
 * and started again (`readAgain`): TanStack Query would hand its answer to the new request.
 */
export function requestValidation(client: QueryClient, modelId: string): Promise<void> {
  return readAgain(client, { queryKey: validationKey(modelId) });
}

/** The texts of an issue, as Archi's checkers bind them. */
export interface IssueTexts {
  readonly name: string;
  readonly description: string;
  /** HTML of `<p>` and `<b>` only; the values in it are escaped. */
  readonly explanation: string;
}

const escaped = { interpolation: { escapeValue: true } } as const;

/** Archi's default name of a class (ArchiLabelProvider.getDefaultName). */
const typeName = (type: string) => defaultName(type) || type;

export function issueTexts(issue: ValidationIssue, t: TFunction): IssueTexts {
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
        explanation: t('validator.issues.invalidRelations.explanation', { ...values, ...escaped }),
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
        explanation: t('validator.issues.viewpoint.explanation', {
          type: typeName(object.type),
          viewpoint,
          kind: t('validator.issues.viewpoint.element'),
          ...escaped,
        }),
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
        explanation: t(`validator.issues.${issue.check}.explanation`, {
          name: object.label,
          ...escaped,
        }),
      };
  }
}

/** The text of a category row: "Errors (3 items)". */
export function categoryText(level: IssueLevel, count: number, t: TFunction): string {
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
  t: TFunction,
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
