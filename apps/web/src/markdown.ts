// Markdown as Archi renders documentation (MarkdownConverter of
// archi-master/com.archimatetool.markdown): CommonMark with autolinks, inserted text (++text++),
// strikethrough, and tables, and HTML in the text. Unlike Archi's embedded browser, the HTML is
// sanitised with DOMPurify, without styles and forms, and links open in a new tab.

import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';

const markdown = new MarkdownIt({ html: true, linkify: true }).use(insert);

/**
 * What documentation may not hold beyond DOMPurify's defaults: styles, which could lay it over the
 * workbench, and forms, which could pose as part of it. Names and IDs get a prefix, so that they
 * cannot clobber those of the page.
 */
const FORBIDDEN = {
  FORBID_TAGS: [
    'style',
    'form',
    'input',
    'button',
    'textarea',
    'select',
    'option',
    'optgroup',
    'datalist',
    'fieldset',
    'legend',
    'label',
    'output',
    'dialog',
  ],
  FORBID_ATTR: ['style'],
  SANITIZE_NAMED_PROPS: true,
};

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName.toLowerCase() === 'a' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** The text as sanitised HTML. */
export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(markdown.render(text), FORBIDDEN);
}
