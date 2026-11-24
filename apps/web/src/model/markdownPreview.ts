// Whether documentation shows as text or as its Markdown preview, as both shells remember it per
// browser (ADR-0020): Archi starts with the text (`MARKDOWN_MODE` 0) and keeps the choice for every
// documentation control.

const MARKDOWN_KEY = 'webarchi.properties.markdown';

/** Whether the browser chose the preview last. */
export function savedPreview(): boolean {
  try {
    return window.localStorage.getItem(MARKDOWN_KEY) === 'preview';
  } catch {
    return false;
  }
}

/** Remembers the choice; without storage it holds for the field that made it only. */
export function savePreview(preview: boolean): void {
  try {
    window.localStorage.setItem(MARKDOWN_KEY, preview ? 'preview' : 'text');
  } catch {
    // Not remembered.
  }
}

/** The HTML of a Markdown text: markdown-it and DOMPurify load only when a preview is asked for. */
export const markdownQuery = (text: string, enabled: boolean) => ({
  queryKey: ['markdown', text],
  queryFn: async () => (await import('../markdown.ts')).renderMarkdown(text),
  enabled,
  staleTime: Infinity,
});
