// Markdown as Archi renders documentation (MarkdownConverter of
// archi-master/com.archimatetool.markdown): CommonMark with autolinks, inserted text (++text++),
// strikethrough, and tables, and HTML in the text.
//
// Archi shows the result in an embedded browser of its own, which holds nothing else. Here it
// becomes part of the page that the signed-in user works in, and the text may be another editor's
// or an imported file's. So only the tags and attributes listed below reach the page (ADR-0022,
// issue #302): what Markdown writes and the HTML that formats text. Nothing that takes a style of
// the application, loads from a host, names itself to the page, or opens over it; an image shows as
// a link, and a link names a web or mail address in full and opens in a new tab.

import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';

const markdown = new MarkdownIt({ html: true, linkify: true }).use(insert);

/**
 * The tags of rendered documentation. A tag that is not listed goes and its text stays; DOMPurify
 * drops the content too of the tags whose content is no text of the document, such as `script`,
 * `style`, `svg`, `math`, `title`, and the fallback of `video` and `audio` (its own list, which
 * ADR-0022 names).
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
 * The blocks of HTML that are not listed and that the browser's parser reads as it reads a `div`.
 * Each becomes a `div`, so that the texts of two blocks do not run into one word. A `form` is not
 * among them: its fields can stand in for its own properties, so nothing here touches one.
 */
const BLOCKS = new Set([
  'address',
  'article',
  'aside',
  'center',
  'details',
  'dialog',
  'dir',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'header',
  'hgroup',
  'main',
  'menu',
  'nav',
  'search',
  'section',
  'summary',
]);

/**
 * The addresses that a link may name: a web address or a mail address, in full. An address without
 * a host of its own would be one of the application.
 */
const LINK = /^(?:https?:\/\/|mailto:)/i;

/**
 * Whether a link may name the address: as it is written it starts with the scheme and, for a web
 * address, the two slashes, and the browser reads it as an address by itself, without a page to
 * resolve it against. The value is tested as written because a browser reads an address with
 * anything in or after its scheme, such as a space or a control character, as a relative one: an
 * address of the application.
 */
function isLinkAddress(value: string): boolean {
  if (!LINK.test(value)) {
    return false;
  }
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

type Check = (value: string) => boolean;
const isText: Check = () => true;
const isNumber: Check = (value) => /^-?\d+$/.test(value);
const isCount: Check = (value) => /^\d+$/.test(value);
const TITLE = ['title', isText] as const;
const CELL = new Map([['colspan', isCount], ['rowspan', isCount], TITLE]);

/**
 * The attributes of rendered documentation, per tag, each with what its value may be: the address
 * of a link, the numbering of an ordered list and of its items, the cells that a cell of a table
 * spans, and a title on any text. No `class`, `style`, `id`, or `name`, and nothing that names an
 * address but a link's `href`.
 */
const ATTRIBUTES: ReadonlyMap<string, ReadonlyMap<string, Check>> = new Map([
  ['a', new Map([['href', isLinkAddress], TITLE])],
  [
    'ol',
    new Map([
      ['start', isNumber],
      ['type', (value) => /^[1aAiI]$/.test(value)],
      ['reversed', (value) => value === '' || value.toLowerCase() === 'reversed'],
      TITLE,
    ]),
  ],
  ['li', new Map([['value', isNumber], TITLE])],
  ['td', CELL],
  ['th', CELL],
]);
const ELSEWHERE: ReadonlyMap<string, Check> = new Map([TITLE]);

/** Every listed attribute's name: DOMPurify's own list is not per tag, the hook below is. */
const ALLOWED_ATTR = [
  ...new Set([...ATTRIBUTES.values(), ELSEWHERE].flatMap((attributes) => [...attributes.keys()])),
];

// An instance of its own: the hooks below are of documentation only.
const purifier = DOMPurify(window);

/**
 * What stands in for an image, which is never loaded: a link to it with its description, or with
 * its address when it has none, for the user to follow. An image inside a link, or one whose
 * address is not a web address, is its description alone. Every `a` around an image is a link: one
 * without an address is gone before the image is looked at (below).
 */
function insteadOfImage(image: Element): Node | undefined {
  const source = image.getAttribute('src')?.trim() ?? '';
  const description = image.getAttribute('alt')?.trim() ?? '';
  const document = image.ownerDocument;
  const web = /^https?:/i.test(source) && isLinkAddress(source);
  if (!web || image.closest('a') !== null) {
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

/** What an element holds, taken out of it; one by one, as a text can hold any number of nodes. */
function contentOf(element: Element): DocumentFragment {
  const content = element.ownerDocument.createDocumentFragment();
  while (element.firstChild !== null) {
    content.append(element.firstChild);
  }
  return content;
}

purifier.addHook('uponSanitizeElement', (node, data) => {
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }
  const element = node as Element;
  // What stands in is put behind the element, as DOMPurify puts the content of a tag that it
  // removes: the element goes as every tag that is not listed, and what stands in for it is
  // sanitised next, as any other element is.
  if (data.tagName === 'img') {
    const instead = insteadOfImage(element);
    if (instead !== undefined) {
      element.after(instead);
    }
  } else if (BLOCKS.has(data.tagName)) {
    const block = element.ownerDocument.createElement('div');
    block.append(contentOf(element));
    element.after(block);
  }
});

purifier.addHook('uponSanitizeAttribute', (node, data) => {
  const attributes = ATTRIBUTES.get(node.nodeName.toLowerCase()) ?? ELSEWHERE;
  if (attributes.get(data.attrName)?.(data.attrValue) !== true) {
    data.keepAttr = false;
  }
});

purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName.toLowerCase() !== 'a') {
    return;
  }
  if (node.hasAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  } else {
    // An `a` without an address that a link may name is no link: its content stays, put behind
    // it, where it is sanitised next, and the `a` goes.
    node.after(contentOf(node));
    node.remove();
  }
});

const SANITISE = {
  ALLOWED_TAGS,
  ALLOWED_ATTR,
  // The hook above holds every attribute to its tag and its value. These three are DOMPurify's own
  // settings beneath it, should the hook ever let more through: without the first two DOMPurify
  // keeps every `data-*` and `aria-*` attribute, and the third is its test of an address, which
  // reads past white space and control characters and so is not the test of a link's address.
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOWED_URI_REGEXP: LINK,
  // DOMPurify holds every attribute's value to the pattern of addresses, but those it knows to
  // name none, as `title`; all but `href` are such, and their values are held above.
  ADD_URI_SAFE_ATTR: ALLOWED_ATTR.filter((name) => name !== 'href'),
  RETURN_DOM: true,
} as const;

/** The text as sanitised HTML. */
export function renderMarkdown(text: string): string {
  const rendered = purifier.sanitize(markdown.render(text), SANITISE) as HTMLElement | null;
  if (rendered === null) {
    return '';
  }
  // A link without a text of its own, as one around an image without a description, shows its
  // address: nothing that can be followed is left unseen.
  for (const link of rendered.querySelectorAll('a')) {
    if (link.textContent.trim() === '') {
      link.textContent = link.getAttribute('href');
    }
  }
  return rendered.innerHTML;
}
