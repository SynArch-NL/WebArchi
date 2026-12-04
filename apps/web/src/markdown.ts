// Markdown as Archi renders documentation (MarkdownConverter of
// archi-master/com.archimatetool.markdown): CommonMark with autolinks, inserted text (++text++),
// strikethrough, and tables, and HTML in the text.
//
// Archi shows the result in an embedded browser of its own, which holds nothing else. Here it
// becomes part of the page that the signed-in user works in, and the text may be another editor's
// or an imported file's. So only the tags and attributes listed below reach the page (ADR-0022,
// issue #302): what Markdown writes and the HTML that formats text. Nothing that takes a style of
// the application, loads from a host, names itself to the page, or opens over it; an image shows as
// a link, and a link opens in a new tab.

import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';

const markdown = new MarkdownIt({ html: true, linkify: true }).use(insert);

/**
 * The tags of rendered documentation. A tag that is not listed goes and its text stays; DOMPurify
 * drops the content too of the tags whose content is no text of the document, such as `script`,
 * `style`, `svg`, and `math`.
 */
const ALLOWED_TAGS = [
  // The blocks that Markdown writes.
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  // The text that Markdown writes, with the inserted text of the plugin.
  'a',
  'em',
  'strong',
  's',
  'ins',
  'code',
  // HTML that formats text and takes no attribute to do so.
  'b',
  'i',
  'u',
  'del',
  'sub',
  'sup',
  'small',
  'mark',
  'kbd',
  'samp',
  'var',
  'cite',
  'q',
  'abbr',
  'dfn',
  'span',
  'div',
  'dl',
  'dt',
  'dd',
  'caption',
  'tfoot',
];

/**
 * The attributes of rendered documentation: the address and the title of a link, a title on other
 * text, and the number that an ordered list starts at. No `class`, `style`, `id`, or `name`, and
 * nothing that names an address but a link's `href`.
 */
const ALLOWED_ATTR = ['href', 'title', 'start'];

/**
 * The addresses that a link may name: a web address or a mail address, in full. An address without
 * a host of its own would be one of the application.
 */
const LINK = /^(?:https?:\/\/|mailto:)/i;

// An instance of its own: the hooks below are of documentation only.
const purifier = DOMPurify(window);

/**
 * What stands in for an image, which is never loaded: a link to it with its description, or with
 * its address when it has none, for the user to follow. An image inside a link, or one whose
 * address is not a web address, is its description alone.
 */
function insteadOfImage(image: Element): Node | undefined {
  const source = image.getAttribute('src')?.trim() ?? '';
  const description = image.getAttribute('alt')?.trim() ?? '';
  const document = image.ownerDocument;
  if (!/^https?:\/\//i.test(source) || image.closest('a') !== null) {
    return description === '' ? undefined : document.createTextNode(description);
  }
  const link = document.createElement('a');
  link.setAttribute('href', source);
  link.textContent = description === '' ? source : description;
  const title = image.getAttribute('title');
  if (title !== null) {
    link.setAttribute('title', title);
  }
  return link;
}

purifier.addHook('uponSanitizeElement', (node, data) => {
  if (data.tagName === 'img' && node.nodeType === Node.ELEMENT_NODE) {
    // Put behind the image, as DOMPurify puts the content of a tag that it removes: the image goes
    // as every tag that is not listed, and what stands in for it is sanitised next, as a link is.
    const instead = insteadOfImage(node as Element);
    if (instead !== undefined) {
      (node as Element).after(instead);
    }
  }
});

purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName.toLowerCase() === 'a' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

const SANITISE = {
  ALLOWED_TAGS,
  ALLOWED_ATTR,
  // Without these two, DOMPurify lets every `data-*` and `aria-*` attribute through.
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOWED_URI_REGEXP: LINK,
  // DOMPurify holds every attribute's value to the pattern of addresses, but those it knows to
  // name none, as `title`; the start of a list is such a one.
  ADD_URI_SAFE_ATTR: ['start'],
};

/** The text as sanitised HTML. */
export function renderMarkdown(text: string): string {
  return purifier.sanitize(markdown.render(text), SANITISE);
}
