// The non-visual logic of the properties of diagram components, for both shells (ADR-0020), after
// Archi's property sections of a selected figure (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/propertysections/): the selected components of a view with what each is,
// for their formats; the edits of their formats as the sections of the Appearance, Figure, Image,
// and Legend tabs make them (AbstractECorePropertySection, AbstractMultiControlSection), one command
// for every selected component that has the format; and the edit of a component's own text with
// the label of Archi's command (GroupSection, DiagramConnectionNameDocumentationSection,
// TextContentSection, DiagramModelImageSection).

import type { Operation, ViewContent } from '@webarchi/app-api-client';
import {
  componentKindOf,
  hasFormat,
  type ComponentKind,
  type FormatName,
  type Formats,
} from '@webarchi/core';
import type { TFunction } from 'i18next';
import { useCallback, useMemo, useRef } from 'react';

import { useEditingActions } from '../editing/EditingContext.tsx';

type Fields = Readonly<Record<string, unknown>>;

const textOf = (object: Fields, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/** A selected diagram component with what it is, for its formats. */
export interface FormattedComponent {
  readonly id: string;
  readonly component: Fields;
  readonly kind: ComponentKind;
}

/**
 * The selected components of one view, the shown one first, with the versions of the view's read,
 * which an edit expects.
 */
export interface FormatSelection {
  readonly components: readonly FormattedComponent[];
  readonly versions: Readonly<Record<string, string>>;
  /** The view of the components. */
  readonly viewId: string;
}

/** A diagram component of a view and the view it is in, found by its ID. */
export function findComponent(view: ViewContent['view'], id: string): Fields | undefined {
  const visit = (container: Fields): Fields | undefined => {
    for (const name of ['children', 'sourceConnections']) {
      const list = container[name];
      for (const child of Array.isArray(list) ? (list as Fields[]) : []) {
        if (child.id === id) {
          return child;
        }
        const found = visit(child);
        if (found !== undefined) {
          return found;
        }
      }
    }
    return undefined;
  };
  return visit(view);
}

/** The selected components of the view, the shown one first, with what each is. */
export function formatSelection(content: ViewContent, ids: readonly string[]): FormatSelection {
  return {
    components: ids.flatMap((id) => {
      const component = findComponent(content.view, id);
      if (component === undefined) {
        return [];
      }
      const conceptId =
        textOf(component, 'archimateElement') || textOf(component, 'archimateRelationship');
      const conceptType = content.concepts.find((each) => each.id === conceptId)?.type;
      return [{ id, component, kind: componentKindOf(component, conceptType) }];
    }),
    versions: content.versions,
    viewId: content.view.id,
  };
}

/**
 * A key that names the selected components, for the controls of their formats and texts: another
 * selection has controls of its own, so that what is typed in one applies to the components that it
 * was typed for (`model/leaving.ts`, #571), and to no component selected since.
 */
export const selectionKey = (selection: FormatSelection): string =>
  selection.components.map(({ id }) => id).join(' ');

type SetFormat = Extract<Operation, { type: 'setFormat' }>;
/** One operation of a compound. */
type SingleOperation = Extract<Operation, { type: 'compound' }>['operations'][number];

/**
 * Applies formats to every selected component that has them, under the command's label: one
 * `setFormat`, or a compound of them for several components. An edit of a draft (a typed number, a
 * font dialog) passes the versions that its controls showed when it began, so that a change by
 * someone else read meanwhile conflicts rather than being overwritten (`useFormatDraft`).
 */
export function useFormatEdit(selection: FormatSelection): (
  label: string,
  formats: Formats,
  versions?: FormatSelection['versions'],
  /** Operations that come first in the same edit, such as the addImage of a new image. */
  first?: readonly SingleOperation[],
) => void {
  const { run } = useEditingActions();
  return useCallback(
    (
      label: string,
      formats: Formats,
      versions = selection.versions,
      first: readonly SingleOperation[] = [],
    ) => {
      const names = Object.keys(formats) as FormatName[];
      const operations = selection.components.flatMap(({ id, kind }): SetFormat[] => {
        const own = Object.fromEntries(
          names.filter((name) => hasFormat(kind, name)).map((name) => [name, formats[name]]),
        );
        return Object.keys(own).length === 0
          ? []
          : [
              {
                type: 'setFormat',
                target: { kind: 'component', id },
                formats: own,
                expected: versions[id] ?? '',
              },
            ];
      });
      const all = [...first, ...operations];
      const [only] = all;
      if (operations.length === 0) {
        return;
      }
      if (all.length === 1 && only !== undefined) {
        void run(label, only);
      } else {
        void run(label, { type: 'compound', operations: all });
      }
    },
    [selection, run],
  );
}

/**
 * The versions of the selection when a draft began: `start` takes them, as a typed number's first
 * key or the opening of the font dialog does, and `versions` gives them to the edit.
 */
export function useFormatDraft(selection: FormatSelection): {
  readonly start: () => void;
  readonly versions: () => FormatSelection['versions'];
} {
  const startedAt = useRef(selection.versions);
  const latest = useRef(selection.versions);
  latest.current = selection.versions;
  return useMemo(
    () => ({
      start: () => {
        startedAt.current = latest.current;
      },
      versions: () => startedAt.current,
    }),
    [],
  );
}

/** The operation of an edit of a component's own text, with the label of Archi's command. */
export function componentTextEdit(
  componentId: string,
  field: 'name' | 'documentation' | 'content',
  value: string,
  expected: string,
  t: TFunction,
): { readonly label: string; readonly operation: Operation } {
  const target = { kind: 'component' as const, id: componentId };
  switch (field) {
    case 'name':
      return {
        label: t('editing.labels.rename'),
        operation: { type: 'rename', target, name: value, expected },
      };
    case 'documentation':
      return {
        label: t('editing.labels.setDocumentation'),
        operation: { type: 'setDocumentation', target, documentation: value, expected },
      };
    case 'content':
      return {
        label: t('editing.labels.setContent'),
        operation: { type: 'setContent', target, content: value, expected },
      };
  }
}
