// Markdown as Archi renders documentation (MarkdownConverter of
// archi-master/com.archimatetool.markdown): CommonMark with autolinks, inserted text (++text++),
// strikethrough, and tables, and HTML in the text.
//
// Archi shows the result in an embedded browser of its own, which holds nothing else. Here it
// becomes part of the page that the signed-in user works in, and the text may be another editor's
// or an imported file's. So only the tags and attributes listed below reach the page (ADR-0022,
// issue #302): what Markdown writes and the HTML that formats text. Nothing that takes a style of
// the application, loads from a host, names itself to the page, or opens over it; an image shows as
// a link, and a link names a web or mail address in full, holds text and no block or other link,
// and opens in a new tab.

import { MARKDOWN_EMPTY_END_CELLS } from '@webarchi/core';
import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';

const markdown = new MarkdownIt({ html: true, linkify: true }).use(insert);
// A single line break in the text is a new line, as Archi's renderer writes it
// (`softbreak("<br/>")`, issue #355). The option `breaks` writes a line end behind the `br`, which in
// a `pre` of the text is a second new line.
markdown.renderer.rules.softbreak = () => '<br>';

/**
 * Inside SVG, MathML, a `select`, or a `textarea` of the text, a break stays a line end. A browser's
 * parser ends the first two at a `br`, so that what they hold would show, where it goes with them
 * (ADR-0022). It may leave a `br` out of a `select`, and shows it as text in a `textarea`.
 */
const HOLDS_NO_BREAK = /^<(\/?)(svg|math|select|textarea)(?=[\s/>])/i;
markdown.core.ruler.push('breaks_in_html', (state) => {
  for (const { children } of state.tokens) {
    let within = '';
    let depth = 0;
    for (const token of children ?? []) {
      if (token.type === 'html_inline') {
        const [, end, name = ''] = HOLDS_NO_BREAK.exec(token.content) ?? [];
        const tag = name.toLowerCase();
        if (tag !== '' && (depth === 0 || tag === within) && !token.content.endsWith('/>')) {
          within = tag;
          depth = Math.max(0, depth + (end === '/' ? -1 : 1));
        }
      } else if (token.type === 'softbreak' && depth > 0) {
        token.type = 'text';
        token.content = '\n';
      }
    }
  }
});

/**
 * Beyond the most empty cells that end the rows of a text's Markdown tables
 * (`MARKDOWN_EMPTY_END_CELLS`, ADR-0022, issue #354), a row ends with its last cell that holds
 * text. A browser took seconds to lay out the tables of ten kilobytes of text whose short rows
 * markdown-it fills up to the columns of a wide head.
 */
markdown.core.ruler.after('block', 'bounded_empty_cells', (state) => {
  let left = MARKDOWN_EMPTY_END_CELLS;
  const kept: typeof state.tokens = [];
  for (const token of state.tokens) {
    if (token.type === 'tr_close') {
      // A row's cells are an opening, the cell's inline text, and a closing.
      let empty = 0;
      while (isEmptyCell(kept, kept.length - 3 * (empty + 1))) {
        empty += 1;
      }
      // A row whose cells are all empty keeps its first, so that it keeps its height.
      if (empty > 0 && kept[kept.length - 3 * empty - 1]?.type === 'tr_open') {
        empty -= 1;
      }
      const dropped = Math.max(0, empty - left);
      left -= empty - dropped;
      kept.length -= 3 * dropped;
    }
    kept.push(token);
  }
  state.tokens = kept;
});

/**
 * The cells of a Markdown table without their alignment, which markdown-it writes as a `style`:
 * it never reaches the page (ADR-0022), and the sanitiser would first have the browser read it,
 * which the page's content security policy refuses with an error in the console per cell (#303).
 */
markdown.core.ruler.after('block', 'no_alignment', (state) => {
  for (const token of state.tokens) {
    if (token.type === 'th_open' || token.type === 'td_open') {
      token.attrs = null;
    }
  }
});

/** Whether the tokens from `at` are a cell of a table's body without text. */
function isEmptyCell(tokens: readonly { type: string; content: string }[], at: number): boolean {
  return (
    at >= 0 &&
    tokens[at]?.type === 'td_open' &&
    tokens[at + 1]?.type === 'inline' &&
    tokens[at + 1]?.content === '' &&
    tokens[at + 2]?.type === 'td_close'
  );
}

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
 * a host of its own is never a link: a browser would resolve it against the page, so into the
 * application, whatever the author meant by it. An address in full is a link to the host that it
 * names, the application's own included: documentation may point at a model or a view.
 */
const LINK = /^(?:https?:\/\/|mailto:)/i;

/**
 * Whether a link may name the address: it starts with the scheme and, for a web address, the two
 * slashes, and the browser reads it as an address by itself, without a page to resolve it against.
 * The value is tested as it is written, but for the white space around it, which DOMPurify takes
 * away before it hands the value over; what is tested is what stays in the page. It is not read as
 * a browser reads an address first, because a browser reads an address with anything in or right
 * after its scheme, such as a space or a control character, as one without a host of its own.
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
/**
 * The most cells that a cell of a table spans, each way: the months of a year under one heading. A
 * browser lays out every cell of the grid that the spans make, so a short text with large spans
 * holds the page for seconds or ends it. With this bound a table costs what the length of its
 * text costs, which the preview bounds (`PREVIEW_LENGTH`, ADR-0022 with the measurements, issue
 * #354). A span of 0 is none either: for the rows it means every row that follows.
 */
const SPAN = 12;
const isSpan: Check = (value) => /^[1-9]\d?$/.test(value) && Number(value) <= SPAN;
const TITLE = ['title', isText] as const;
const CELL = new Map([['colspan', isSpan], ['rowspan', isSpan], TITLE]);

/**
 * The attributes of rendered documentation, per tag, each with what its value may be: the address
 * of a link, the numbering of an ordered list and of its items, the cells that a cell of a table
 * spans (at most twelve), and a title on any text. No `class`, `style`, `id`, or `name`, and
 * nothing that names an address but a link's `href`.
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

/**
 * The tags that a link may hold: text, and what formats text. Every other tag of the list is a
 * block or a link.
 */
const IN_A_LINK = new Set([
  'br',
  'em',
  'strong',
  's',
  'ins',
  'code',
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
]);

/**
 * What a link does not hold: another link, a block of the list, or a block that becomes a `div`.
 * The page reads the sanitised HTML again, and its parser ends a link at the next link and moves
 * a block out of a paragraph, with what the link held: either leaves a link with nothing to see.
 * Such content reaches a link through an element that is removed, as an `object`, or as a table in
 * a paragraph, which the sanitiser's own document allows.
 */
const NOT_IN_A_LINK = [...ALLOWED_TAGS.filter((tag) => !IN_A_LINK.has(tag)), ...BLOCKS].join(',');

/**
 * The characters that show nothing: white space, control characters, those that a browser draws
 * no glyph for, such as the zero width space, the soft hyphen, and the Hangul fillers, the marks
 * of an interlinear annotation, and the blank Braille pattern. No list of them is complete for
 * every font: these are the ones found by measuring every character in a browser.
 */
const UNSEEN = /[\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800\ufff9-\ufffb]/gu;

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
 * that is no link is gone before the image is looked at (below).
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
  // Its content is not sanitised yet, so this also finds what is still inside an element that
  // will be removed: more than what stays, never less.
  if (node.hasAttribute('href') && node.querySelector(NOT_IN_A_LINK) === null) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
    return;
  }
  // An `a` without an address that a link may name, or with content that a link does not hold, is
  // no link. A `span` takes its place and its content, where it is sanitised next. A `span` and
  // not the bare content: a browser takes time that grows with the square of their number to put
  // text beside text, and a paragraph can hold many such `a`.
  const plain = node.ownerDocument.createElement('span');
  plain.append(contentOf(node));
  node.replaceWith(plain);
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
  // A link that shows no text of its own, as one around an image without a description, shows its
  // address: nothing that can be followed is left unseen. A link holds only text and what formats
  // it (above), so the page reads every link from the HTML as it is here. The address is written
  // as text: this is behind the sanitiser.
  for (const link of rendered.querySelectorAll('a')) {
    if (link.textContent.replace(UNSEEN, '') === '') {
      link.textContent = link.getAttribute('href');
    }
  }
  return rendered.innerHTML;
}
