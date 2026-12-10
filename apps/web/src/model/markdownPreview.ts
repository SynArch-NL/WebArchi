// Whether documentation shows as text or as its Markdown preview, as both shells remember it per
// browser (ADR-0020): Archi starts with the text (`MARKDOWN_MODE` 0) and keeps the choice for every
// documentation control.

import { readStored, writeStored } from '../browserStorage.ts';

/** Whether the browser chose the preview last. */
export function savedPreview(): boolean {
  return readStored('markdownPreview') === 'preview';
}

/** Remembers the choice; without storage it holds for the field that made it only. */
export function savePreview(preview: boolean): void {
  writeStored('markdownPreview', preview ? 'preview' : 'text');
}

/**
 * How much of a text the preview renders, in UTF-16 code units (ADR-0022, issue #354). Rendering
 * costs time in the reader's browser that grows with the text, and for some texts faster: Markdown
 * tables with short rows under a wide head, a long table, and a long run of tags that are not listed
 * or of images that show as their description alone. Up to this length every text that was measured
 * renders and is laid out within a second in headless Chromium on a loaded machine; the text itself
 * has no bound, and the field's Text shows all of it.
 */
export const PREVIEW_LENGTH = 10_000;

/** The part of a text that the preview renders: its start, without half of a surrogate pair. */
export function previewedText(text: string): string {
  if (text.length <= PREVIEW_LENGTH) {
    return text;
  }
  const last = text.charCodeAt(PREVIEW_LENGTH - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? PREVIEW_LENGTH - 1 : PREVIEW_LENGTH);
}

/**
 * The code points of a text, so that a character outside the basic plane, as an emoji, counts once
 * and not as the two code units of its pair. Closer to what a reader counts than code units, not
 * equal to it: a sequence joined by a zero width joiner, a flag, or a letter with a combining mark
 * counts as several, and the cut may fall inside such a sequence.
 */
export function characterCount(text: string): number {
  let count = text.length;
  for (let at = 0; at < text.length - 1; at += 1) {
    const unit = text.charCodeAt(at);
    const next = text.charCodeAt(at + 1);
    if (unit >= 0xd800 && unit <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      count -= 1;
      at += 1;
    }
  }
  return count;
}

/**
 * The HTML of the start of a Markdown text that the preview renders (`previewedText`): markdown-it
 * and DOMPurify load only when a preview is asked for.
 */
export const markdownQuery = (text: string, enabled: boolean) => {
  const shown = previewedText(text);
  return {
    queryKey: ['markdown', shown],
    queryFn: async () => (await import('../markdown.ts')).renderMarkdown(shown),
    enabled,
    staleTime: Infinity,
  };
};
