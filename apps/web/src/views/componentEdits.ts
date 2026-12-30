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
  formatsOf,
  hasFormat,
  readFormat,
  type ComponentKind,
  type FormatName,
  type Formats,
} from '@webarchi/core';
import { AS_READ, together, type Left } from '@webarchi/editing';
import type { TFunction } from 'i18next';
import { useCallback, useMemo, useRef } from 'react';

import { useEditingActions, type AskedEdit } from '../editing/EditingContext.tsx';
import type { AddImage } from '../editing/imageChoice.ts';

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

type SetFormat = Extract<Operation, { type: 'setFormat' }>;

/** The place of an edit that sets an image, and what adds the image first when the model does not hold it. */
export interface ImageFirst {
  readonly asked: AskedEdit;
  readonly add: AddImage | undefined;
}

/**
 * Formats to set; or, for a control that changes a part of what is stored as a whole, such as one option of
 * a legend, what makes them in the edit's turn from the formats of the shown component: as the control
 * showed them, with what the own edits since changed (#570).
 */
export type FormatChange = Formats | ((now: Formats) => Formats);

/**
 * Applies formats to every selected component that has them, under the command's label: one
 * `setFormat`, or a compound of them for several components. An edit of a draft (a typed number, a
 * colour, a font dialog) passes the selection as its controls showed it when it began, so that a change by
 * someone else read meanwhile conflicts rather than being overwritten (`useFormatDraft`; a colour's is
 * kept by its picker, `model/colourPicker.ts`).
 */
export function useFormatEdit(
  selection: FormatSelection,
): (label: string, change: FormatChange, shown?: FormatSelection, image?: ImageFirst) => void {
  const { run } = useEditingActions();
  return useCallback(
    (label: string, change: FormatChange, shown = selection, image?: ImageFirst) => {
      const formatsLeft = (left: Left, { id, component, kind }: FormattedComponent) =>
        left(
          { kind: 'component', id },
          shown.versions[id] ?? '',
          Object.fromEntries(
            formatsOf(kind).map((name) => [name, readFormat(component, kind, name)]),
          ) as Formats,
        );
      const operationsOf = (left: Left) => {
        const [control] = shown.components;
        const formats =
          typeof change !== 'function'
            ? change
            : change(control === undefined ? {} : formatsLeft(left, control).value);
        return selection.components.flatMap((each): SetFormat[] => {
          const own = Object.entries(formats).filter(([name]) =>
            hasFormat(each.kind, name as FormatName),
          );
          return own.length === 0
            ? []
            : [
                {
                  type: 'setFormat',
                  target: { kind: 'component', id: each.id },
                  formats: Object.fromEntries(own),
                  expected: formatsLeft(left, each).version,
                },
              ];
        });
      };
      const edit = (left: Left) => {
        const formats = operationsOf(left);
        const adds = image?.add === undefined || formats.length === 0 ? [] : [image.add];
        return together([...adds, ...formats]);
      };
      const known = edit(AS_READ);
      if (known !== undefined) {
        const made = typeof change === 'function' ? edit : known;
        void run(label, made, undefined, undefined, undefined, undefined, image?.asked);
      }
    },
    [selection, run],
  );
}

/** The selection as shown when a draft began. */
export interface FormatDraft {
  /** Takes it, as a typed number's first key or the opening of the font dialog does. */
  readonly start: () => void;
  /** Gives it to the edit. */
  readonly shown: () => FormatSelection;
}

/** The selection for the draft of one control: another control has its own, as each may wait. */
export function useFormatDraft(selection: FormatSelection): FormatDraft {
  const startedAt = useRef(selection);
  const latest = useRef(selection);
  latest.current = selection;
  return useMemo(
    () => ({
      start: () => {
        startedAt.current = latest.current;
      },
      shown: () => startedAt.current,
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
