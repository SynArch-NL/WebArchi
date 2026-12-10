// What a Markdown preview says when it renders only the start of its text (`PREVIEW_LENGTH`,
// ADR-0022, issue #354), in both shells.

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { characterCount, PREVIEW_LENGTH, previewedText } from './markdownPreview.ts';

/**
 * A paragraph below the preview of a text longer than the preview renders: how much it shows, and
 * that the field's Text shows all of it. Nothing for a text that the preview renders whole. The
 * bound is in code units; the note counts code points (`characterCount`), closer to what
 * its reader counts.
 */
export function PreviewCut({ text }: { text: string }) {
  const { t } = useTranslation();
  const counts = useMemo(
    () =>
      text.length <= PREVIEW_LENGTH
        ? undefined
        : { shown: characterCount(previewedText(text)), total: characterCount(text) },
    [text],
  );
  if (!counts) {
    return null;
  }
  return (
    <p>
      <em>
        {t('properties.previewCut', {
          shown: counts.shown.toLocaleString('en'),
          total: counts.total.toLocaleString('en'),
        })}
      </em>
    </p>
  );
}
