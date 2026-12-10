// What a Markdown preview says when it renders only the start of its text (`PREVIEW_LENGTH`,
// ADR-0022, issue #354), in both shells.

import { useTranslation } from 'react-i18next';

import { PREVIEW_LENGTH, previewedText } from './markdownPreview.ts';

/**
 * A paragraph below the preview of a text longer than the preview renders: how much it shows, and
 * that the field's Text shows all of it. Nothing for a text that the preview renders whole.
 */
export function PreviewCut({ text }: { text: string }) {
  const { t } = useTranslation();
  if (text.length <= PREVIEW_LENGTH) {
    return null;
  }
  return (
    <p>
      <em>
        {t('properties.previewCut', {
          shown: previewedText(text).length.toLocaleString('en'),
          total: text.length.toLocaleString('en'),
        })}
      </em>
    </p>
  );
}
