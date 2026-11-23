// The preview of a label expression for both shells (ADR-0020), which WebArchi adds to Archi's
// LabelRendererSection (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// propertysections/LabelRendererSection.java): the label that the shown component would show with
// the expression being typed, or for a folder that of its first item, rendered by the app-api as
// the view and the model tree render them, once the typing pauses.

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LABEL_EXPRESSION } from '@webarchi/core';
import { useEffect, useState } from 'react';

import { componentLabelPreviewQuery, folderLabelPreviewQuery } from '../api/queries.ts';

/** How long typing pauses before the preview renders the expression. */
export const PREVIEW_DELAY_MS = 300;
/** The longest expression that the preview reads take (`LabelPreviewQuery` of the app-api). */
export const PREVIEW_MAX_LENGTH = 2000;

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

/** What `useLabelPreview` renders, as the shell gives it. */
export interface LabelPreviewInput {
  readonly modelId: string;
  /** The expression as it is typed. */
  readonly text: string;
  readonly preview: PreviewScope;
}

/**
 * The preview of the label for an expression being typed: `settled` is the expression once the
 * typing pauses, `previewable` whether the preview takes it, and `rendered` the read of the label.
 */
export function useLabelPreview(input: LabelPreviewInput) {
  const { modelId, text, preview } = input;
  const settled = useDebounced(text, PREVIEW_DELAY_MS);
  // A longer expression is saved, but the preview, a read with the expression in its address,
  // does not take it.
  const previewable = settled.length <= PREVIEW_MAX_LENGTH;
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
  return { settled, previewable, rendered };
}
