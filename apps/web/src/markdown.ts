// Markdown as Archi renders documentation (MarkdownConverter of
// archi-master/com.archimatetool.markdown): CommonMark with autolinks, inserted text (++text++),
// strikethrough, and tables, and HTML in the text. Unlike Archi's embedded browser, the HTML is
// sanitised with DOMPurify, and links open in a new tab.

import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';

const markdown = new MarkdownIt({ html: true, linkify: true }).use(insert);

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName.toLowerCase() === 'a' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** The text as sanitised HTML. */
export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(markdown.render(text));
}
