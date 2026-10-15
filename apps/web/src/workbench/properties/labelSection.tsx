// The Label tab (iteration 13), rebuilt after Archi's LabelRendererSection (archi-master/
// com.archimatetool.editor/src/com/archimatetool/editor/propertysections/LabelRendererSection.java
// and PropertySectionTextControl): the label expression of the selected components or folders in
// a field of several lines, with Archi's hint "Add an expression here", applied when the field
// loses the focus or on Ctrl+Enter as one "Set expression" for every selected object. An empty
// expression is no expression.
//
// WebArchi adds a preview, which Archi does not have: the label that the shown component would
// show with the expression being typed, or for a folder that of its first item, rendered by the
// app-api as the view and the model tree render them.

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import { hasLabelExpression, LABEL_EXPRESSION } from '@webarchi/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { componentLabelPreviewQuery, folderLabelPreviewQuery } from '../../api/queries.ts';
import { useEditing } from '../../editing/EditingContext.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { useEditSelection } from './edits.ts';
import type { FormatSelection } from './formatSections.tsx';
import styles from './PropertiesPanel.module.css';
import { Field } from './sections.tsx';

/** How long typing pauses before the preview renders the expression. */
const PREVIEW_DELAY_MS = 300;
/** The longest expression that the preview reads take (`LabelPreviewQuery` of the app-api). */
const PREVIEW_MAX_LENGTH = 2000;

/** The text after it has not changed for a while. */
function useDebounced(text: string, delay: number): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(text);
    }, delay);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, delay]);
  return settled;
}

/** The label expression of an object's features, empty without one. */
export function expressionOf(object: Readonly<Record<string, unknown>>): string {
  const features = object.features;
  return Array.isArray(features)
    ? (((features as { name?: unknown; value?: unknown }[]).find(
        (feature) => feature.name === LABEL_EXPRESSION,
      )?.value as string | undefined) ?? '')
    : '';
}

/** What the preview renders: a component of a view, or the first item of a folder. */
export type PreviewScope =
  | { readonly kind: 'component'; readonly viewId: string; readonly componentId: string }
  | { readonly kind: 'folder'; readonly folderId: string };

/**
 * The field of a label expression with its preview of the label for the expression being typed;
 * for a folder, the preview names the item that it shows. The expression applies at the version(s)
 * that the field showed when the typing started, as `TextField` does, so that a change by someone
 * else read meanwhile conflicts rather than being overwritten.
 */
function LabelExpressionField<Version>({
  expression,
  version,
  onCommit,
  preview,
}: {
  expression: string;
  /** The version(s) of what the field shows, as read. */
  version: Version;
  onCommit: (expression: string, version: Version) => void;
  preview: PreviewScope;
}) {
  const { t } = useTranslation();
  const { revision } = useEditing();
  const [text, setText] = useState(expression);
  const typing = useRef(false);
  const typedAt = useRef(version);
  useEffect(() => {
    if (!typing.current) {
      setText(expression);
    }
  }, [expression, revision]);
  const settled = useDebounced(text, PREVIEW_DELAY_MS);
  // A longer expression is saved, but the preview, a read with the expression in its address,
  // does not take it.
  const previewable = settled.length <= PREVIEW_MAX_LENGTH;
  const { modelId } = useWorkbench();
  // One query of the two runs, for the scope of the preview.
  const ofComponent = useQuery({
    ...componentLabelPreviewQuery(
      modelId,
      preview.kind === 'component' ? preview.viewId : '',
      preview.kind === 'component' ? preview.componentId : '',
      settled,
    ),
    enabled: preview.kind === 'component' && previewable,
    placeholderData: keepPreviousData,
  });
  const ofFolder = useQuery({
    ...folderLabelPreviewQuery(modelId, preview.kind === 'folder' ? preview.folderId : '', settled),
    enabled: preview.kind === 'folder' && previewable,
    placeholderData: keepPreviousData,
  });
  const rendered = preview.kind === 'component' ? ofComponent : ofFolder;
  const commit = () => {
    typing.current = false;
    if (text !== expression) {
      onCommit(text, typedAt.current);
    }
  };
  const result = rendered.data;
  const previewLabel =
    result?.object === undefined
      ? t('properties.label.preview')
      : t('properties.label.previewOf', { name: result.object.name });
  return (
    <>
      <Field label={t('properties.component.labelExpression')}>
        <textarea
          className={styles.text}
          aria-label={t('properties.component.labelExpression').replace(/:$/, '')}
          placeholder={t('properties.label.placeholder')}
          value={text}
          rows={4}
          onChange={(event) => {
            if (!typing.current) {
              typedAt.current = version;
            }
            typing.current = true;
            setText(event.currentTarget.value);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              commit();
            }
          }}
        />
      </Field>
      <Field label={previewLabel}>
        <output className={styles.preview} aria-label={t('properties.label.preview')}>
          {!previewable
            ? t('properties.label.previewTooLong', { max: PREVIEW_MAX_LENGTH })
            : rendered.isError
              ? t('properties.label.previewFailed')
              : (result?.text ??
                (settled === ''
                  ? t('properties.label.noExpression')
                  : preview.kind === 'folder' && result !== undefined && result.object === undefined
                    ? t('properties.label.noItem')
                    : ''))}
        </output>
      </Field>
    </>
  );
}

type SetLabelExpression = Extract<Operation, { type: 'setLabelExpression' }>;

/** The Label tab of the selected components of a view: every one has a label expression. */
export function ComponentLabelTab({ selection }: { selection: FormatSelection }) {
  const { t } = useTranslation();
  const { run } = useEditing();
  const [first] = selection.components;
  if (first === undefined) {
    return null;
  }
  return (
    <LabelExpressionField
      expression={expressionOf(first.component)}
      version={selection.versions}
      preview={{ kind: 'component', viewId: selection.viewId, componentId: first.id }}
      onCommit={(expression, versions) => {
        const operations = selection.components
          .filter(({ kind }) => hasLabelExpression(kind))
          .map(({ id }): SetLabelExpression => ({
            type: 'setLabelExpression',
            target: { kind: 'component', id },
            expression,
            expected: versions[id] ?? '',
          }));
        const [only] = operations;
        const label = t('editing.labels.setExpression');
        if (operations.length === 1 && only !== undefined) {
          void run(label, only);
        } else if (operations.length > 1) {
          void run(label, { type: 'compound', operations });
        }
      }}
    />
  );
}

/** The Label tab of the selected folders, with the version of the shown folder as read. */
export function FolderLabelTab({
  folderId,
  expression,
  version,
}: {
  folderId: string;
  expression: string;
  version: string;
}) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  return (
    <LabelExpressionField
      expression={expression}
      version={version}
      preview={{ kind: 'folder', folderId }}
      onCommit={(typed, typedVersion) => {
        edit(t('editing.labels.setExpression'), typedVersion, ({ target, expected }) =>
          target.kind === 'folder' && 'id' in target
            ? {
                type: 'setLabelExpression',
                target: { kind: 'folder', id: target.id },
                expression: typed,
                expected,
              }
            : undefined,
        );
      }}
    />
  );
}
