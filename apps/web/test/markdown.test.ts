// @vitest-environment jsdom
// DOMPurify sanitises wrongly in happy-dom (it keeps <script>), so this runs in jsdom, which
// DOMPurify is tested against.
//
// What documentation may show is a closed list (ADR-0022, issue #302), so the tests ask two things
// of every hostile text: that nothing outside the list is left, and that what the text tried is
// gone. The list is written out here, apart from the one in the code, and so are the names of
// every element and attribute of HTML, SVG, and MathML, which the last tests feed through the
// rendering: a tag or attribute that is added to the code's list alone fails them.

import DOMPurify from 'dompurify';
import { describe, expect, it, vi } from 'vitest';

import { renderMarkdown } from '../src/markdown.ts';

const html = (markdown: string) => {
  const container = document.createElement('div');
  container.innerHTML = renderMarkdown(markdown);
  return container;
};

/** The tags that rendered documentation may hold. */
const TAGS = new Set(
  (
    'p br hr h1 h2 h3 h4 h5 h6 blockquote pre code ul ol li table thead tbody tr th td ' +
    'a em strong s ins ' +
    'b i u del sub sup small mark kbd samp var cite q abbr dfn span div dl dt dd caption tfoot'
  ).split(' '),
);

/** The attributes that a tag may hold, beside a title; a link gets its target and `rel` from the rendering. */
const ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  a: ['href', 'target', 'rel'],
  ol: ['start', 'type', 'reversed'],
  li: ['value'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
};
const attributesOf = (tag: string): readonly string[] => ['title', ...(ATTRIBUTES[tag] ?? [])];

/** Every tag and attribute of rendered documentation that is not on the list. */
function outsideTheList(rendered: Element): string[] {
  const found: string[] = [];
  for (const element of rendered.querySelectorAll('*')) {
    const tag = element.localName;
    if (!TAGS.has(tag) || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      found.push(`<${tag}>`);
    }
    for (const name of element.getAttributeNames()) {
      if (!attributesOf(tag).includes(name)) {
        found.push(`<${tag} ${name}>`);
      }
    }
  }
  return found;
}

/** The addresses that rendered documentation names: only a link may, for the user to follow. */
const addresses = (rendered: Element) =>
  [...rendered.querySelectorAll('*')].flatMap((element) =>
    element
      .getAttributeNames()
      .filter((name) => /^(?:https?:)?\/\/|^data:/iu.test(element.getAttribute(name) ?? ''))
      .map((name) => `${element.localName} ${name}`),
  );

/** Every element name of HTML: those of the standard, and those that it once had or never took. */
const HTML_ELEMENTS = (
  'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption ' +
  'cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset ' +
  'figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ' +
  'ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup ' +
  'option output p picture pre progress q rp rt ruby s samp script search section select ' +
  'selectedcontent slot small source span strong style sub summary sup table tbody td template ' +
  'textarea tfoot th thead time title tr track u ul var video wbr ' +
  'acronym applet basefont bgsound big blink center command content dir element fencedframe font ' +
  'frame frameset image isindex keygen listing marquee menuitem model multicol nextid nobr ' +
  'noembed noframes param permission plaintext portal rb rtc shadow spacer strike tt xmp ' +
  'x-custom'
).split(' ');

/** Every element name of SVG, with those that SVG once had. */
const SVG_ELEMENTS = (
  'svg a animate animateMotion animateTransform circle clipPath defs desc discard ellipse feBlend ' +
  'feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting ' +
  'feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR ' +
  'feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight ' +
  'feSpecularLighting feSpotLight feTile feTurbulence filter foreignObject g image line ' +
  'linearGradient marker mask metadata mpath path pattern polygon polyline radialGradient rect ' +
  'script set stop style switch symbol text textPath title tspan use view ' +
  'altGlyph altGlyphDef altGlyphItem animateColor cursor font font-face font-face-format ' +
  'font-face-name font-face-src font-face-uri glyph glyphRef hkern missing-glyph tref vkern'
).split(' ');

/** Every element name of MathML, with those of its earlier versions. */
const MATHML_ELEMENTS = (
  'math annotation annotation-xml maction menclose merror mfenced mfrac mglyph mi mlabeledtr ' +
  'mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub ' +
  'msubsup msup mtable mtd mtext mtr munder munderover none semantics'
).split(' ');

/**
 * Every attribute name of HTML: those of every element, those of some, those that HTML once had,
 * and a handler, a `data-*`, an `aria-*`, and a namespaced one of each kind. Without `is`, with
 * which an element goes whole.
 */
const HTML_ATTRIBUTES = (
  'accesskey autocapitalize autocorrect autofocus class contenteditable dir draggable ' +
  'enterkeyhint exportparts hidden id inert inputmode itemid itemprop itemref itemscope itemtype ' +
  'lang nonce part popover role slot spellcheck style tabindex title translate writingsuggestions ' +
  'abbr accept accept-charset action allow allowfullscreen alpha alt as async autocomplete ' +
  'autoplay blocking charset checked cite closedby color colorspace cols colspan command ' +
  'commandfor content controls coords crossorigin data datetime decoding default defer dirname ' +
  'disabled download enctype fetchpriority for form formaction formenctype formmethod ' +
  'formnovalidate formtarget headers height high href hreflang http-equiv imagesizes imagesrcset ' +
  'integrity ismap kind label list loading loop low max maxlength media method min minlength ' +
  'multiple muted name nomodule novalidate open optimum pattern ping placeholder playsinline ' +
  'popovertarget popovertargetaction poster preload readonly referrerpolicy rel required reversed ' +
  'rows rowspan sandbox scope selected shadowrootclonable shadowrootdelegatesfocus shadowrootmode ' +
  'shadowrootserializable shape size sizes span src srcdoc srclang srcset start step target type ' +
  'usemap value width wrap ' +
  'align alink archive axis background bgcolor border bordercolor cellpadding cellspacing char ' +
  'charoff classid clear code codebase codetype compact declare event face frame frameborder ' +
  'hspace language link longdesc marginheight marginwidth nohref noshade nowrap profile rev rules ' +
  'scheme scrolling standby summary text valign valuetype version vlink vspace ' +
  'onclick onerror onload onfocus onmouseover onbeforetoggle onanimationstart ' +
  'data-rac aria-label xmlns xml:lang xlink:href'
).split(' ');

/** The links of rendered documentation: the text and the address of each. */
const links = (rendered: Element) =>
  [...rendered.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')]);

/** The pages that the application could be read at, to resolve an address against. */
const PAGES = ['https://app.example.org/models/m1/views/v1', 'http://app.example.org/'];

/**
 * The links whose address has no host of its own: a browser resolves such an address against the
 * page, so into the application. Every link has an `href`, and on no page of the application does
 * it resolve to that page's own origin. No text of the tests that ask this names the application's
 * host: an address in full that does is a link, as any address in full (the test of it is below).
 */
function linksIntoTheApplication(rendered: Element): string[] {
  const found: string[] = [];
  for (const link of rendered.querySelectorAll('a')) {
    const address = link.getAttribute('href');
    for (const page of PAGES) {
      const resolved = address === null ? null : URL.parse(address, page);
      if (
        resolved === null ||
        !['http:', 'https:', 'mailto:'].includes(resolved.protocol) ||
        resolved.origin === new URL(page).origin
      ) {
        found.push(`${JSON.stringify(address)} on ${page}`);
      }
    }
  }
  return found;
}

describe('documentation as Markdown', () => {
  it("renders Archi's extensions: autolinks, inserted text, strikethrough, and tables", () => {
    const rendered = html(
      'See https://www.archimatetool.com, ++new++ and ~~old~~.\n\n| a | b |\n| - | - |\n| 1 | 2 |',
    );
    expect(rendered.querySelector('a')?.getAttribute('href')).toBe('https://www.archimatetool.com');
    expect(rendered.querySelector('ins')?.textContent).toBe('new');
    expect(rendered.querySelector('s')?.textContent).toBe('old');
    expect([...rendered.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual([
      '1',
      '2',
    ]);
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('has the browser read no style for the alignment of a table, which the page refuses (#303)', () => {
    // markdown-it writes the alignment as a `style`. The page never shows it (ADR-0022), but the
    // sanitiser has the browser read its text first, and the content security policy then refuses
    // every such style with an error in the console.
    const read = vi.spyOn(DOMParser.prototype, 'parseFromString');
    try {
      const rendered = html('| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |');
      expect(read).toHaveBeenCalled();
      expect(read.mock.calls.map(([text]) => text).join('\n')).not.toContain('style');
      expect([...rendered.querySelectorAll('th, td')].map((cell) => cell.textContent)).toEqual([
        'a',
        'b',
        'c',
        '1',
        '2',
        '3',
      ]);
      expect(outsideTheList(rendered)).toEqual([]);
    } finally {
      read.mockRestore();
    }
  });

  it('keeps what Markdown writes: headings, emphasis, lists, quotes, code, rules, and links', () => {
    const rendered = html(
      [
        '# One',
        '###### Six',
        'A *soft* and **strong** word, `code`, and a  ',
        'hard break.',
        '',
        '- a',
        '  - nested',
        '',
        '3. three',
        '4. four',
        '',
        '> quoted',
        '',
        '```js',
        'const a = "<b>";',
        '```',
        '',
        '---',
        '',
        '[Archi](https://www.archimatetool.com "The tool") and <mail@example.org>.',
      ].join('\n'),
    );
    expect(rendered.querySelector('h1')?.textContent).toBe('One');
    expect(rendered.querySelector('h6')?.textContent).toBe('Six');
    expect(rendered.querySelector('em')?.textContent).toBe('soft');
    expect(rendered.querySelector('strong')?.textContent).toBe('strong');
    expect(rendered.querySelector('p > code')?.textContent).toBe('code');
    expect(rendered.querySelector('p > br')).not.toBeNull();
    expect(rendered.querySelector('ul > li > ul > li')?.textContent).toBe('nested');
    expect(rendered.querySelector('ol')?.getAttribute('start')).toBe('3');
    expect([...rendered.querySelectorAll('ol > li')].map((item) => item.textContent)).toEqual([
      'three',
      'four',
    ]);
    expect(rendered.querySelector('blockquote')?.textContent.trim()).toBe('quoted');
    // The code keeps its text; the class that names its language is not kept, as no class is.
    expect(rendered.querySelector('pre > code')?.textContent).toBe('const a = "<b>";\n');
    expect(rendered.querySelector('pre > code')?.hasAttribute('class')).toBe(false);
    expect(rendered.querySelector('hr')).not.toBeNull();
    const [archi, mail] = [...rendered.querySelectorAll('a')];
    expect(archi?.getAttribute('href')).toBe('https://www.archimatetool.com');
    expect(archi?.getAttribute('title')).toBe('The tool');
    expect(mail?.getAttribute('href')).toBe('mailto:mail@example.org');
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('shows a single line break as a new line, as Archi does (#355)', () => {
    // MarkdownConverterTests.toHtml_Softbreak of Archi: one break is a `br`, two are a paragraph.
    expect(renderMarkdown('Hello\nWorld')).toBe('<p>Hello<br>World</p>\n');
    expect(renderMarkdown('Hello\n\nWorld')).toBe('<p>Hello</p>\n<p>World</p>\n');
    // A file of another system ends its lines otherwise.
    expect(renderMarkdown('Hello\r\nWorld')).toBe('<p>Hello<br>World</p>\n');
    // A `pre` within a line shows a line end in the HTML too, so there is none beside the `br`.
    expect(renderMarkdown('Hello <pre>one\ntwo</pre>')).toContain('<pre>one<br>two</pre>');
    // In a list, a quotation, emphasis, and a link too.
    const rendered = html(
      '- one\n  more\n\n> two\n> more\n\n**three\nmore**\n\n[four\nmore](https://example.org/)',
    );
    for (const place of ['li', 'blockquote', 'strong', 'a']) {
      expect(rendered.querySelectorAll(`${place} br`), place).toHaveLength(1);
    }
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('leaves a line break that is none in the text as it is', () => {
    // Between the rows of a table and the items of a list, in code, and in HTML.
    for (const text of [
      '| a |\n| - |\n| 1 |\n| 2 |',
      '- one\n- two',
      '# One\n## Two',
      '`one\ntwo`',
      '```\none\ntwo\n```',
      '<div>\none\ntwo\n</div>',
    ]) {
      expect(html(text).querySelector('br'), text).toBeNull();
    }
  });

  it('keeps the HTML that only formats text, as Archi shows it', () => {
    const rendered = html(
      '<b>bold</b> <i>italic</i> <u>under</u> H<sub>2</sub>O x<sup>2</sup> <kbd>Ctrl</kbd> ' +
        '<mark>marked</mark> <del>gone</del><br>next\n\n' +
        '<table><caption>Sizes</caption><tr><th>a</th></tr><tr><td>1</td></tr></table>\n\n' +
        '<dl><dt>Term</dt><dd>Meaning</dd></dl>\n\n<div><span>in a block</span></div>',
    );
    for (const [tag, text] of [
      ['b', 'bold'],
      ['i', 'italic'],
      ['u', 'under'],
      ['sub', '2'],
      ['sup', '2'],
      ['kbd', 'Ctrl'],
      ['mark', 'marked'],
      ['del', 'gone'],
      ['caption', 'Sizes'],
      ['th', 'a'],
      ['td', '1'],
      ['dt', 'Term'],
      ['dd', 'Meaning'],
      ['div > span', 'in a block'],
    ] as const) {
      expect(rendered.querySelector(tag)?.textContent, tag).toBe(text);
    }
    expect(rendered.querySelector('br')).not.toBeNull();
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('removes what could run', () => {
    const rendered = html(
      '<b onclick="alert(0)">bold</b> <script>alert(1)</script><img src="x.png" onerror="alert(2)"> ' +
        '[link](javascript:alert(3)) <a href="javascript:alert(4)">four</a> ' +
        '<a href=" java\tscript:alert(5)">five</a> <iframe srcdoc="<script>alert(6)</script>"></iframe>' +
        '<object data="https://example.org/a.swf"></object><embed src="https://example.org/a.swf">',
    );
    expect(rendered.querySelector('b')?.textContent).toBe('bold');
    // Markdown leaves a link to a script as the text that was typed, which is all that is left.
    expect(rendered.innerHTML).not.toMatch(/alert\((?!3)/u);
    // A link to a script is no link: its text stays.
    expect(rendered.querySelector('a')).toBeNull();
    expect(rendered.textContent).toContain('four five');
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual([]);
  });

  it('keeps no class, so that documentation cannot take a style of the application', () => {
    // The class names of the CSS modules are the same for every client. The touch shell's own is
    // `position: fixed; inset: 0`: with it, a block of documentation covered the screen
    // (documentationPreview.test.tsx shows that with the shells' own styles).
    const rendered = html(
      '<div class="_shell_fa5c57 status-panel">Your session has ended. ' +
        '<a class="_button_1x2y3" href="https://example.org/sign-in">Sign in again</a></div>\n\n' +
        '<p class="_overlay_1x2y3">p</p> <span CLASS="_menu_1x2y3">span</span>\n\n' +
        '```_shell_fa5c57\ncode\n```',
    );
    expect(rendered.querySelectorAll('[class]')).toHaveLength(0);
    expect(rendered.querySelector('div')?.textContent).toContain('Your session has ended.');
    expect(rendered.querySelector('a')?.getAttribute('href')).toBe('https://example.org/sign-in');
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('keeps no attribute that styles, names, or changes how an element behaves', () => {
    const rendered = html(
      '<div style="position:fixed;inset:0;z-index:9999" id="root" hidden>block</div>\n\n' +
        '<p data-rac data-testid="menu" aria-hidden="true" aria-label="Sign in" role="dialog">p</p>\n\n' +
        '<span tabindex="0" contenteditable="true" draggable="true" popover="auto" inert ' +
        'accesskey="s" autofocus dir="rtl" lang="en" slot="s" part="p" ' +
        'exportparts="p" translate="no" spellcheck="true" nonce="n" itemprop="p">span</span>\n\n' +
        '<table background="https://example.org/t.png" bgcolor="red" width="9999" border="9" ' +
        'align="right" cellpadding="99"><tr><td background="https://example.org/c.png" ' +
        'nowrap height="9999" headers="h" scope="col" abbr="c">cell</td></tr></table>\n\n' +
        '<ol compact start="7"><li type="i">item</li></ol>',
    );
    expect(rendered.querySelector('div')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('p')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('span')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('table')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('td')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('ol')?.getAttributeNames()).toEqual(['start']);
    expect(rendered.querySelector('li')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('td')?.textContent).toBe('cell');
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual([]);
  });

  it('keeps the numbering of an ordered list and the cells that a cell of a table spans', () => {
    // What the text says, not how it looks: an item that the text calls "step c", and a cell
    // that stands under its own heading.
    const rendered = html(
      '<ol type="a" start="3" reversed><li value="9">x</li><li>y</li></ol>\n\n' +
        '<table><thead><tr><th colspan="2" rowspan="1">H</th></tr></thead>' +
        '<tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table>',
    );
    expect(rendered.innerHTML).toBe(
      '<ol type="a" start="3" reversed=""><li value="9">x</li><li>y</li></ol>\n' +
        '<table><thead><tr><th colspan="2" rowspan="1">H</th></tr></thead>' +
        '<tbody><tr><td rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></tbody></table>',
    );
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('keeps such an attribute only with a value of its kind: a number, or a kind of numbering', () => {
    const rendered = html(
      '<ol type="disc" start="x" reversed="no" title="A list"><li value="nine">x</li></ol>\n\n' +
        '<ol start="https://example.org/s" type="javascript:alert(1)"><li value="//example.org/v">y</li></ol>\n\n' +
        '<ol start="-2" type="I" reversed="REVERSED"><li value="-1">z</li></ol>\n\n' +
        '<table><tr><td colspan="-1" rowspan="https://example.org/r">c</td>' +
        '<th colspan="2 " rowspan="1e3">h</th></tr></table>',
    );
    expect(
      [...rendered.querySelectorAll('ol, li, td, th')].map((element) =>
        element.getAttributeNames().map((name) => `${name}=${element.getAttribute(name) ?? ''}`),
      ),
    ).toEqual([
      ['title=A list'],
      [],
      [],
      [],
      ['start=-2', 'type=I', 'reversed=REVERSED'],
      ['value=-1'],
      [],
      // DOMPurify takes the white space around a value away.
      ['colspan=2'],
    ]);
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual([]);
  });

  it('keeps a span of a cell from 1 to 12 only, so that a short text makes no grid that holds the page', () => {
    // A browser lays out every cell of the grid that the spans make: 400 rows of one cell that
    // spans 1000 columns and 400 rows end the page (ADR-0022 has the measurement). A span of 0
    // means, for the rows, every row that follows.
    const spans = ['1', '2', '12', '13', '0', '012', '99', '100', '1000', '65534', '+2', '1.0'];
    const rendered = html(
      `<table><tr>${spans.map((span) => `<td colspan="${span}" rowspan="${span}">c</td>`).join('')}</tr>` +
        '<tr><th colspan="12" rowspan="13">h</th><th colspan="1000" rowspan="12">h</th></tr></table>',
    );
    expect(
      [...rendered.querySelectorAll('td, th')].map((cell) => [
        cell.getAttribute('colspan'),
        cell.getAttribute('rowspan'),
      ]),
    ).toEqual([
      ['1', '1'],
      ['2', '2'],
      ['12', '12'],
      ...spans.slice(3).map(() => [null, null]),
      ['12', null],
      [null, '12'],
    ]);
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('fills the short rows of Markdown tables up to 10,000 empty cells per text (issue #354)', () => {
    // markdown-it fills every row up to the columns of the head: a row of two characters under a
    // head of 256 columns makes 256 cells. Beyond the bound the rows end at their last cell with
    // text, and a cell that is empty in the text stays where it is.
    const head = `|${'h|'.repeat(256)}\n|${'-|'.repeat(256)}\n`;
    const short = '|x\n'.repeat(100);
    const rendered = html(`${head}${short}\n${head}${short}|x||z\n`);
    const rows = [...rendered.querySelectorAll('tbody tr')].map((row) => row.children.length);
    expect(rows).toHaveLength(201);
    // 39 rows of the first table are filled up (39 × 255 empty cells), and the 40th up to the
    // bound; every other row ends with its text.
    expect(rows.slice(0, 39)).toEqual(Array.from({ length: 39 }, () => 256));
    expect(rows[39]).toBe(1 + 10_000 - 39 * 255);
    expect(rows.slice(40, 200)).toEqual(Array.from({ length: 160 }, () => 1));
    const last = [...(rendered.querySelectorAll('tbody tr')[200]?.children ?? [])];
    expect(last.map((cell) => cell.textContent)).toEqual(['x', '', 'z']);
    expect(rendered.querySelectorAll('td:empty')).toHaveLength(10_001);
    // A table that fits in the bound is filled up as before.
    expect(
      [...html('|a|b|c|\n|-|-|-|\n|x\n').querySelectorAll('tbody td')].map(
        (cell) => cell.textContent,
      ),
    ).toEqual(['x', '', '']);
  });

  it('keeps a row whose cells are all empty beyond the bound on empty cells (issue #354)', () => {
    // 40 rows of one cell under a head of 256 columns spend the 10,000 empty cells.
    const spent = `|${'h|'.repeat(256)}\n|${'-|'.repeat(256)}\n${'|x\n'.repeat(40)}\n`;
    const rendered = html(`${spent}|a|b|\n|-|-|\n|x|y|\n||\n|z|w|\n`);
    const rows = [...(rendered.querySelectorAll('table')[1]?.querySelectorAll('tbody tr') ?? [])];
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['x', 'y'],
      [''],
      ['z', 'w'],
    ]);
  });

  it('keeps an attribute only on its own tag: an address on a link, a start on an ordered list', () => {
    const rendered = html(
      '<div href="https://example.org/x" start="3" title="t" colspan="2" value="4" type="a">d</div>\n\n' +
        '<p href="mailto:a@example.org" start="1" rowspan="2" reversed>p ' +
        '<span href="https://example.org/x" value="1">s</span></p>\n\n' +
        '<ul start="3" type="a" reversed><li start="3" href="https://example.org/x" colspan="2">x</li></ul>\n\n' +
        '<ol href="https://example.org/x" colspan="2" value="1"><li>y</li></ol>\n\n' +
        '<table href="https://example.org/x" start="2"><tr start="2" colspan="2">' +
        '<td href="https://example.org/x" start="2" value="3" type="a">c</td></tr></table>\n\n' +
        '<a href="https://example.org/x" start="2" colspan="2" value="3" type="a" reversed>a</a>',
    );
    expect(
      [...rendered.querySelectorAll('*')]
        .filter((element) => element.getAttributeNames().length > 0)
        .map((element) => [element.localName, ...element.getAttributeNames()]),
    ).toEqual([
      ['div', 'title'],
      ['a', 'href', 'target', 'rel'],
    ]);
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual(['a href']);
  });

  it('keeps no ID and no name, which could stand in for those of the page (DOM clobbering)', () => {
    const rendered = html(
      '<a id="root" name="getElementById" href="https://example.org/">a</a> ' +
        '<div id="cookie">div</div> <img name="body" src="https://example.org/a.png" alt="image">' +
        '<form id="forms" name="location"><input name="attributes"></form>\n\n' +
        '<h1 id="user-content-top">Top</h1>',
    );
    expect(rendered.querySelectorAll('[id], [name]')).toHaveLength(0);
    expect(rendered.querySelector('h1')?.textContent).toBe('Top');
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('removes styles, forms, and what opens over the page, and keeps their text', () => {
    const rendered = html(
      '<div>' +
        '<style>body { display: none }</style>' +
        '<link rel="stylesheet" href="https://example.org/cover.css">' +
        '<form action="https://example.org/"><label>Password <input name="password"></label>' +
        '<textarea>typed</textarea><select><option>a</option></select>' +
        '<button formaction="https://example.org/">Sign in</button></form>' +
        '<dialog open>A dialog</dialog>' +
        '<details open><summary>Summary</summary>Details</details>' +
        '<marquee>Moving</marquee><center>Centred</center><font size="7" color="red">Large</font>' +
        'Text</div>',
    );
    for (const tag of [
      'style',
      'link',
      'form',
      'label',
      'input',
      'textarea',
      'select',
      'option',
      'button',
      'dialog',
      'details',
      'summary',
      'marquee',
      'center',
      'font',
    ]) {
      expect(rendered.querySelector(tag), tag).toBeNull();
    }
    const text = rendered.querySelector('div')?.textContent ?? '';
    expect(text).not.toContain('display: none');
    for (const kept of ['Password', 'A dialog', 'Summary', 'Details', 'Moving', 'Large', 'Text']) {
      expect(text, kept).toContain(kept);
    }
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual([]);
  });

  it('drops SVG and MathML with what they hold', () => {
    const rendered = html(
      'Before ' +
        '<svg width="9999" height="9999" viewBox="0 0 1 1"><rect width="1" height="1"/>' +
        '<text>svg text</text><image href="https://example.org/a.png"/>' +
        '<use href="https://example.org/a.svg#a"/><a href="https://example.org/"><text>svg link</text></a>' +
        '<foreignObject><div>foreign</div></foreignObject><style>p { display: none }</style></svg>' +
        '<math display="block"><mi>x</mi><mtext>math text</mtext>' +
        '<annotation-xml encoding="text/html"><div>annotation</div></annotation-xml>' +
        '<maction actiontype="statusline" href="https://example.org/">action</maction></math>' +
        ' after',
    );
    for (const tag of ['svg', 'math', 'rect', 'text', 'image', 'use', 'foreignObject', 'mi']) {
      expect(rendered.querySelector(tag), tag).toBeNull();
    }
    expect(rendered.textContent).toBe('Before  after\n');
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual([]);
  });

  it('writes no `br` for a line break inside SVG, MathML, a list of options, or a text field (#355)', () => {
    // A browser's parser ends SVG and MathML at a `br`, and what they hold would show. A break
    // behind them is a new line again.
    expect(
      renderMarkdown(
        'Logo:\n<svg viewBox="0 0 24 24"><style>\n.a { fill: #f00 }\n</style>\n<svg>\n<text>inner</text>' +
          '</svg>\n<g/>\n<text>ACME</text>\n</svg>\nafter',
      ),
    ).toBe('<p>Logo:<br><br>after</p>\n');
    expect(
      renderMarkdown('Sum: <MATH>\n<mi>x</mi> <script>\nalert(1)\n</script></MATH>\nafter'),
    ).toBe('<p>Sum: <br>after</p>\n');
    // One that ends itself holds nothing, and a name that only begins so is another tag.
    expect(renderMarkdown('a <svg/>one\ntwo')).toBe('<p>a one<br>two</p>\n');
    expect(renderMarkdown('a <svg-icon>one\ntwo</svg-icon>')).toBe('<p>a one<br>two</p>\n');
    // Of these two the tags go and the text stays: no `br` as text, and no two words as one.
    expect(renderMarkdown('a <textarea>one\ntwo</textarea>\nb')).toBe('<p>a one\ntwo<br>b</p>\n');
    expect(renderMarkdown('a <select><option>one\ntwo</option></select>\nb')).toBe(
      '<p>a one\ntwo<br>b</p>\n',
    );
    // An end without its beginning changes nothing.
    expect(renderMarkdown('a</svg>\nb')).toBe('<p>a<br>b</p>\n');
  });

  describe('an image', () => {
    it('is not loaded: it shows as a link with its description, for the user to follow', () => {
      const rendered = html(
        '![A diagram](https://example.org/diagram.png "Its title")\n\n' +
          '<img src="https://example.org/pixel.gif" alt="" width="1" height="1">\n\n' +
          '<img src="http://example.org/plain.png">',
      );
      expect(rendered.querySelector('img')).toBeNull();
      const links = [...rendered.querySelectorAll('a')];
      expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
        ['https://example.org/diagram.png', 'A diagram'],
        // Without a description the address is the text, so that nothing is named unseen.
        ['https://example.org/pixel.gif', 'https://example.org/pixel.gif'],
        ['http://example.org/plain.png', 'http://example.org/plain.png'],
      ]);
      expect(links.map((link) => link.getAttribute('title'))).toEqual(['Its title', null, null]);
      for (const link of links) {
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      }
      expect(outsideTheList(rendered)).toEqual([]);
      expect(addresses(rendered)).toEqual(['a href', 'a href', 'a href']);
    });

    it("is its description alone when its address is not another host's, or inside a link", () => {
      const rendered = html(
        '![Relative](/api/models/m/images?path=a.png) ![](relative.png) ' +
          '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Inline"> ' +
          '<img src="javascript:alert(1)" alt="Script"> <img alt="No address"> ' +
          '[![Badge](https://example.org/badge.svg)](https://example.org/project)',
      );
      expect(rendered.querySelector('img')).toBeNull();
      expect(
        [...rendered.querySelectorAll('a')].map((link) => [
          link.getAttribute('href'),
          link.textContent,
        ]),
      ).toEqual([['https://example.org/project', 'Badge']]);
      expect(rendered.textContent).toBe('Relative  Inline Script No address Badge\n');
      expect(outsideTheList(rendered)).toEqual([]);
    });

    it('is not loaded by any other element or attribute either', () => {
      const rendered = html(
        '<img srcset="https://example.org/a.png 2x" alt="set">' +
          '<picture><source srcset="https://example.org/b.png" media="(min-width: 1px)">' +
          '<img src="https://example.org/c.png" alt="picture"></picture>' +
          '<video src="https://example.org/d.mp4" poster="https://example.org/e.png" autoplay>' +
          '<source src="https://example.org/f.mp4"><track src="https://example.org/g.vtt">video</video>' +
          '<audio src="https://example.org/h.mp3" autoplay>audio</audio>' +
          '<input type="image" src="https://example.org/i.png">' +
          '<image src="https://example.org/j.png" alt="image">' +
          '<body background="https://example.org/k.png">' +
          '<div background="https://example.org/l.png">block</div>' +
          '<link rel="preload" as="image" href="https://example.org/m.png">' +
          '<link rel="dns-prefetch" href="//example.org">' +
          '<meta http-equiv="refresh" content="0;url=https://example.org/">' +
          '<base href="https://example.org/">' +
          '<iframe src="https://example.org/"></iframe><frame src="https://example.org/">' +
          '<bgsound src="https://example.org/n.mp3"><applet code="a.class"></applet>' +
          '<a href="https://example.org/o" ping="https://example.org/ping">link</a>',
      );
      expect(outsideTheList(rendered)).toEqual([]);
      // Every address left is one of a link, which loads nothing until the user follows it.
      expect(new Set(addresses(rendered))).toEqual(new Set(['a href']));
      expect([...rendered.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
        'https://example.org/c.png',
        'https://example.org/j.png',
        'https://example.org/o',
      ]);
      expect(rendered.textContent.trim()).toBe('setpictureimageblocklink');
    });
  });

  describe('a link', () => {
    it("opens in a new tab, without the opener and the referrer, whatever the text's own says", () => {
      const rendered = html(
        '[Archi](https://www.archimatetool.com) ' +
          '<a href="https://example.org/" target="_top" rel="opener">top</a> ' +
          '<a href="HTTP://example.org/" target="_self">self</a> ' +
          '<a target="_top">no address</a>',
      );
      const all = [...rendered.querySelectorAll('a')];
      expect(all.map((link) => link.getAttribute('href'))).toEqual([
        'https://www.archimatetool.com',
        'https://example.org/',
        'HTTP://example.org/',
      ]);
      for (const link of all) {
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      }
      // An `a` without an address is no link, and takes no target.
      expect(rendered.textContent).toContain('no address');
      expect(outsideTheList(rendered)).toEqual([]);
    });

    it('names a web address or a mail address in full; with any other address it is no link', () => {
      const rendered = html(
        '[web](https://example.org/a?b=c#d) [mail](mailto:mail@example.org) ' +
          '<a href=" https://example.org/trimmed ">spaces around</a> ' +
          '[relative](/api/models) [path](other/page) [fragment](#top) [host](//example.org/a) ' +
          '<a href="http:example.org">no slashes</a> <a href="https:\\\\example.org">backslashes</a> ' +
          '<a href="ftp://example.org/a">ftp</a> <a href="tel:+31201234567">tel</a> ' +
          '<a href="sms:+31201234567">sms</a> ' +
          '<a href="file:///etc/hosts">file</a> <a href="data:text/html,x">data</a> ' +
          '<a href="blob:https://example.org/1">blob</a> <a href="vbscript:x">vbscript</a> ' +
          '<a href="https://">no host</a> <a href="https://[::1">no end</a> ' +
          '<a title="A title">no address</a>',
      );
      expect(links(rendered)).toEqual([
        ['web', 'https://example.org/a?b=c#d'],
        ['mail', 'mailto:mail@example.org'],
        ['spaces around', 'https://example.org/trimmed'],
      ]);
      // The text of what is no link stays, as plain text: nothing looks like a link and is none.
      expect(rendered.textContent.trim()).toBe(
        'web mail spaces around relative path fragment host no slashes backslashes ftp tel sms ' +
          'file data blob vbscript no host no end no address',
      );
      expect(outsideTheList(rendered)).toEqual([]);
      expect(linksIntoTheApplication(rendered)).toEqual([]);
    });

    // DOMPurify tests an address with its white space and control characters taken out; a browser
    // takes out only tabs and line ends, and reads what is left as a relative address when the
    // scheme does not stand: an address of the application itself, with the reader's session.
    it.each([
      ['a space before the colon', 'https ://../../../../../api/models/m/export'],
      ['a space before the colon of a mail address', 'mailto :/../../api/x'],
      ['a space between the slashes', 'https:/ /../../api/x'],
      ['a space after the colon', 'https: //example.org/x'],
      ['a no-break space', 'https\u00a0://../../../api/x'],
      ['a line separator', 'https\u2028://../../../api/x'],
      ['a space as a character reference', 'https&#x20;://../../../api/x'],
      ['a control character after the colon', 'https:\u0001//../../api/x'],
      ['a control character in the scheme', 'http\u0001s://../../api/x'],
      ['a control character before the scheme', '\u0001https://example.org/x'],
      ['a tab after the colon', 'https:\t//example.org/x'],
      ['a line end in the scheme', 'ht\ntps://example.org/x'],
    ])('is no link with %s in its address', (_name, address) => {
      const rendered = html(`<a href="${address}" title="t">Sign in again</a>`);
      // No `a` is left: a `span` holds the text, which reads as plain text.
      expect(rendered.innerHTML).toBe('<p><span>Sign in again</span></p>\n');
    });

    it('is no link either when Markdown writes such an address, or an image has it', () => {
      const rendered = html(
        '[md](<https ://../../api/x>) ![image](<https ://../../api/y>) ' +
          '<img src="https:/ /../../api/z" alt="html image"> <img src="https://"> ' +
          '<img src="mailto:mail@example.org" alt="mail">',
      );
      expect(rendered.innerHTML).toBe('<p><span>md</span> image html image  mail</p>\n');
    });

    it('resolves to no address of the application, whatever stands in or around its scheme', () => {
      // Every character that a parser of HTML, DOMPurify, or a browser's reading of an address
      // may skip, at every place in the start of an address that would be one of the application
      // without its scheme.
      const skipped = [
        0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x01, 0x1f, 0x7f, 0x85, 0xa0, 0xad, 0x1680, 0x2000,
        0x200b, 0x2028, 0x2029, 0x202f, 0x3000, 0xfeff, 0x5c, 0x2f, 0x3a,
      ];
      const texts: string[] = [];
      for (const [start, rest] of [
        ['https://', '../../../../api/models/m/export'],
        ['http://', '../../../../api/models/m/export'],
        ['mailto:', '/../../../../api/models/m/export'],
        ['HTTPS://', '/api/models/m/export'],
      ] as const) {
        for (let at = 0; at <= start.length; at += 1) {
          for (const code of skipped) {
            const address = `${start.slice(0, at)}&#${String(code)};${start.slice(at)}${rest}`;
            texts.push(`<a href="${address}">a</a>`, `<img src="${address}" alt="i">`);
          }
        }
      }
      expect(texts).toHaveLength(1564);
      let kept = 0;
      for (const text of texts) {
        const rendered = html(text);
        expect(linksIntoTheApplication(rendered), text).toEqual([]);
        expect(outsideTheList(rendered), text).toEqual([]);
        kept += rendered.querySelectorAll('a').length;
      }
      // Some stay links, to a host of their own: the test is not passed by leaving every one out.
      expect(kept).toBeGreaterThan(50);
    });

    it("stays a link when it names a host in full, the application's own included", () => {
      // Documentation may point at a model or a view. What is no link is an address without a
      // host of its own, which a browser would resolve into the application whatever was meant.
      const rendered = html(
        '[The view](https://app.example.org/models/m1/views/v1) [Relative](/models/m1/views/v1) ' +
          '[Other](https://example.org/models/m1)',
      );
      expect(links(rendered)).toEqual([
        ['The view', 'https://app.example.org/models/m1/views/v1'],
        ['Other', 'https://example.org/models/m1'],
      ]);
      expect(rendered.textContent).toBe('The view Relative Other\n');
    });

    it('shows its address when it has no text of its own, so that none is followed unseen', () => {
      const rendered = html(
        '[![](https://example.org/b.svg)](https://example.org/p) ' +
          '<a href="https://example.org/"><img src="https://example.org/logo.png"></a> ' +
          '<a href="https://example.org/empty"></a> [](https://example.org/q) ' +
          '<a href="mailto:mail@example.org"> <br>\u00a0<span></span></a> ' +
          '<a href="https://example.org/s"><script>alert(1)</script><style>a {}</style></a>',
      );
      expect(links(rendered)).toEqual([
        ['https://example.org/p', 'https://example.org/p'],
        ['https://example.org/', 'https://example.org/'],
        ['https://example.org/empty', 'https://example.org/empty'],
        ['https://example.org/q', 'https://example.org/q'],
        ['mailto:mail@example.org', 'mailto:mail@example.org'],
        ['https://example.org/s', 'https://example.org/s'],
      ]);
      expect(outsideTheList(rendered)).toEqual([]);
    });

    it.each([
      ['a zero width space', '\u200b'],
      ['a zero width non-joiner', '\u200c'],
      ['a zero width joiner', '\u200d'],
      ['a left-to-right mark', '\u200e'],
      ['a word joiner', '\u2060'],
      ['a soft hyphen', '\u00ad'],
      ['a combining grapheme joiner', '\u034f'],
      ['a Mongolian vowel separator', '\u180e'],
      ['a Hangul filler', '\u3164'],
      ['a Hangul choseong filler', '\u115f'],
      ['a halfwidth Hangul filler', '\uffa0'],
      ['a blank Braille pattern', '\u2800'],
      ['an interlinear annotation anchor', '\ufff9'],
      ['an interlinear annotation separator', '\ufffa'],
      ['an interlinear annotation terminator', '\ufffb'],
      ['a variation selector', '\ufe0f'],
      ['a control character', '\u0085'],
      ['a no-break space', '\u00a0'],
      ['a byte order mark', '\ufeff'],
      ['an ideographic space', '\u3000'],
    ])('shows its address when its text is only %s, which shows nothing', (_name, unseen) => {
      const text = unseen.repeat(3);
      const rendered = html(
        `[${text}](https://example.org/md) <a href="https://example.org/html"><b>${text}</b> ${unseen}</a> ` +
          `[${unseen}x${unseen}](https://example.org/seen)`,
      );
      expect(links(rendered)).toEqual([
        ['https://example.org/md', 'https://example.org/md'],
        ['https://example.org/html', 'https://example.org/html'],
        // With anything to see, the text stays as it was written.
        [`${unseen}x${unseen}`, 'https://example.org/seen'],
      ]);
    });

    it('writes the address that it shows, and the description of an image, as text', () => {
      // The address is given behind the sanitiser, so nothing would take markup out of it.
      const address = 'https://example.org/?<img src=x onerror=alert(1)><b>bold</b>&amp;"';
      const escaped = address.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      const description = '<img src=x onerror=alert(2)><i>italic</i>';
      const rendered = html(
        `<a href="${escaped}"></a> <a href="${escaped}"><br></a> ` +
          `<img src="${escaped}"> <img src="${escaped}" alt="${description}"> ` +
          `<img src="/relative.png" alt="${description}">`,
      );
      expect(rendered.querySelectorAll('img, b, i')).toHaveLength(0);
      expect(links(rendered)).toEqual([
        [address, address],
        [address, address],
        [address, address],
        [description, address],
      ]);
      for (const link of rendered.querySelectorAll('a')) {
        expect(link.children).toHaveLength(0);
      }
      expect(rendered.textContent).toBe(
        `${address} ${address} ${address} ${description} ${description}\n`,
      );
      expect(outsideTheList(rendered)).toEqual([]);
    });

    it.each(['object', 'marquee', 'applet'])(
      'is no link when it holds a link, as through an %s, which is removed: the link inside stays',
      (tag) => {
        // The parser lets a link stand in a link inside such an element. With the element gone, the
        // page would read one link after the other, and the first with nothing to see.
        const text =
          `See <a href="https://example.org/unseen"><${tag}>` +
          `<a href="https://example.org/seen">the manual</a></${tag}></a>.`;
        expect(renderMarkdown(text)).toBe(
          '<p>See <span><a href="https://example.org/seen" target="_blank" rel="noopener noreferrer">' +
            'the manual</a></span>.</p>\n',
        );
        expect(links(html(text))).toEqual([['the manual', 'https://example.org/seen']]);
      },
    );

    it.each([
      [
        'a table, in a paragraph',
        'Numbers: <a href="https://example.org/report"><table><tr><td>Q1</td></tr></table></a>',
        [],
        'Numbers: Q1',
      ],
      [
        'a table with a link in a cell, in a paragraph',
        'Numbers: <a href="https://example.org/1"><table><tr><td><a href="https://example.org/2">in</a>' +
          '</td></tr></table></a>',
        [['in', 'https://example.org/2']],
        'Numbers: in',
      ],
      [
        'a block that reached a paragraph through a button',
        '<p>One <a href="https://example.org/1"><button><div>two</div></button> three</a></p>',
        [],
        'One two three',
      ],
      [
        'a block that becomes a div',
        '<p>One <a href="https://example.org/1"><object><section>two</section></object></a></p>',
        [],
        'One two',
      ],
      [
        'a paragraph in a paragraph',
        '<p>One <a href="https://example.org/1"><object><p>two</p></object></a></p>',
        [],
        'One two',
      ],
      [
        'an item of a list in an item',
        '<ul><li><a href="https://example.org/1"><object><li>two</li></object></a></li></ul>',
        [],
        'two',
      ],
      [
        'a block, in a block',
        '<div><a href="https://example.org/1"><h3>Title</h3></a></div>',
        [],
        'Title',
      ],
      [
        'a block beside an image, which then shows as a link of its own',
        '<div><a href="https://example.org/1"><img src="https://example.org/i.png" alt="image">' +
          '<h3>Title</h3></a></div>',
        [['image', 'https://example.org/i.png']],
        'imageTitle',
      ],
      [
        'text and what formats it, beside a link with a block',
        '<div><a href="https://example.org/1"><b>bold</b> <span><code>code</code></span><br></a>' +
          '<a href="https://example.org/2"><hr></a></div>',
        [['bold code', 'https://example.org/1']],
        'bold code',
      ],
    ])(
      'holds text and no block, so that the page reads it as it is: %s',
      (_name, text, expected, shown) => {
        // The page has a doctype, where a table ends a paragraph; the sanitiser's document has none.
        expect(document.compatMode).toBe('CSS1Compat');
        const rendered = html(text);
        expect(links(rendered)).toEqual(expected);
        expect(rendered.textContent.trim()).toBe(shown);
        expect(outsideTheList(rendered)).toEqual([]);
        // The links are those of the HTML that the rendering returned: none came of the reading.
        expect([...renderMarkdown(text).matchAll(/<a /gu)]).toHaveLength(expected.length);
      },
    );

    it('holds every tag of the list that formats text, and no other tag of the list', () => {
      // The test's own list of what a link holds. An `object` keeps the tag inside the link for
      // the parser, and is removed.
      const text = new Set(
        'br em strong s ins code b i u del sub sup small mark kbd samp var cite q abbr dfn span'.split(
          ' ',
        ),
      );
      const held: string[] = [];
      for (const tag of TAGS) {
        const rendered = html(
          `<div><a href="https://example.org/x">t<object><${tag} href="https://example.org/y">x</${tag}></object></a></div>`,
        );
        expect(rendered.textContent, tag).toContain('t');
        if (rendered.querySelector(`a ${tag}`) !== null) {
          held.push(tag);
        } else if (rendered.querySelector(tag) !== null) {
          // What a link does not hold stays, and the `a` around it is no link.
          expect(links(rendered), tag).toEqual(tag === 'a' ? [['x', 'https://example.org/y']] : []);
        }
      }
      expect(held.sort()).toEqual([...text].sort());
    });

    it('leaves its content sanitised when it is no link', () => {
      const rendered = html(
        '<a href="/x"><img src="x" onerror="alert(1)" alt="alt"><script>alert(2)</script>' +
          '<b onclick="alert(3)" class="c">bold</b><svg><a href="https://example.org/">s</a></svg>' +
          '<a href="javascript:alert(4)">inner</a><i id="i">i</i></a> after',
      );
      expect(rendered.innerHTML).toBe(
        '<p><span>alt<b>bold</b></span><span>inner</span><i>i</i> after</p>\n',
      );
    });
  });

  describe('a block that is not on the list', () => {
    it('becomes a plain block, so that the texts of two blocks do not run together', () => {
      const rendered = html(
        '<center>Line one</center><center>Line two</center>' +
          '<section>one</section><article>two</article><aside>three</aside>' +
          '<header>four</header><footer>five</footer><main>six</main><nav>seven</nav>' +
          '<details open><summary>Summary</summary>Details</details>' +
          '<figure><figcaption>Caption</figcaption></figure><address>Address</address>' +
          '<hgroup>Group</hgroup><search>Search</search><dialog open>Dialog</dialog>' +
          '<fieldset>Fields</fieldset><menu><li>Menu</li></menu><dir><li>Dir</li></dir>',
      );
      expect(rendered.innerHTML).toBe(
        '<div>Line one</div><div>Line two</div>' +
          '<div>one</div><div>two</div><div>three</div>' +
          '<div>four</div><div>five</div><div>six</div><div>seven</div>' +
          '<div><div>Summary</div>Details</div>' +
          '<div><div>Caption</div></div><div>Address</div>' +
          '<div>Group</div><div>Search</div><div>Dialog</div>' +
          '<div>Fields</div><div><li>Menu</li></div><div><li>Dir</li></div>',
      );
      expect(outsideTheList(rendered)).toEqual([]);
    });

    it('keeps nothing of its own but its content, which is sanitised as any other', () => {
      const rendered = html(
        '<section class="_shell_fa5c57" id="root" title="t" onclick="alert(1)" style="position:fixed">' +
          '<script>alert(2)</script><img src="x" onerror="alert(3)" alt="alt">' +
          '<b onclick="alert(4)">bold</b><svg><a href="https://example.org/">s</a></svg>' +
          '<nav><a href="/api/models">relative</a></nav></section>',
      );
      expect(rendered.innerHTML).toBe('<div>alt<b>bold</b><div><span>relative</span></div></div>');
    });

    it('is left alone when it is a form, whose fields can stand in for its own properties', () => {
      // In a browser, `ownerDocument` of this form is its field, and making a block of the form
      // would fail on it. So a form goes as any tag that is not listed, and its text is not kept
      // apart.
      const rendered = html(
        '<form><input name="ownerDocument"><input name="after">one</form><form>two</form>',
      );
      expect(rendered.innerHTML).toBe('onetwo');
    });
  });

  it('drops with what they hold the tags whose content is no text of the document', () => {
    // DOMPurify's own list, which ADR-0022 names: beside SVG and MathML, what a browser shows
    // only in place of something that it cannot do, and what is read as text and not as HTML.
    const rendered = html(
      'a<title>title text</title>b' +
        '<video controls>video text <a href="https://example.org/">v</a></video>' +
        '<audio>audio text</audio><iframe>frame text</iframe><noscript>noscript text</noscript>' +
        '<noembed>noembed text</noembed><noframes>noframes text</noframes>' +
        '<template>template text</template><style>style text</style><script>script text</script>' +
        '<xmp>xmp text</xmp><selectedcontent>selected text</selectedcontent>c' +
        // A `plaintext` takes all that follows it as text, so it comes last, in a block of its
        // own that holds no markup: only the list drops it then.
        '\n\n<plaintext>\nplaintext text',
    );
    expect(rendered.textContent.trim()).toBe('abc');
    expect(outsideTheList(rendered)).toEqual([]);
  });

  it('drops a listed element that asks to be a custom one, with what it holds', () => {
    // The browser writes the name that an element was made with into its HTML again, also when
    // the attribute is gone, so DOMPurify takes the element away.
    const rendered = html('Before <b is="x-y">custom</b> <span IS="">empty</span> after');
    expect(rendered.innerHTML).toBe('<p>Before   after</p>\n');
  });

  it('treats a tag that is not listed as any such tag, also when it asks to be a custom one', () => {
    // Such a tag goes before its attributes are looked at: its text stays, a block becomes a
    // `div`, and an image a link. No `is` is left in either case.
    const rendered = html(
      'Before <font is="x-y">font</font> <label is="x-y">label</label> after\n\n' +
        '<section is="x-y">section</section>\n\n' +
        'An <img is="x-y" src="https://example.org/i.png" alt="image">',
    );
    expect(rendered.innerHTML).toBe(
      '<p>Before font label after</p>\n<div>section</div>\n' +
        '<p>An <a href="https://example.org/i.png" target="_blank" rel="noopener noreferrer">image</a></p>\n',
    );
  });

  it.each([
    [
      'a style in a table in MathML',
      '<math><mtext><table><mglyph><style><!--</style>' +
        '<img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;"></mglyph></table></mtext></math>',
    ],
    ['a style in SVG', '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">'],
    ['a title in noscript', '<noscript><p title="</noscript><img src=x onerror=alert(1)>">'],
    ['a template', '<template><img src="https://example.org/t.png" onerror="alert(1)"></template>'],
    ['text as it is', '<xmp><img src=x onerror=alert(1)></xmp><plaintext><img src=x onerror=1>'],
    ['a comment', '<!--><img src=x onerror=alert(1)>--> <!-- --!><img src=x onerror=alert(1)>'],
    [
      'a link in a link',
      '<a href="https://example.org/"><a href="https://example.org/2">in</a></a>',
    ],
    [
      'a form in a form',
      '<form><math><mtext></form><form><mglyph><style></math><img src onerror=1>',
    ],
    ['a table that moves its content', '<table><a href="https://example.org/"><tr><td>x</td></tr>'],
    [
      'a link in a link through an element that is removed',
      '<a href="https://example.org/1"><marquee><a href="https://example.org/2">in</a></marquee></a>',
    ],
    [
      'a link around a table in a paragraph',
      'Numbers: <a href="https://example.org/report"><table><tr><td>Q1</td></tr></table></a>',
    ],
    [
      'links in links in cells',
      '<p><a href="https://example.org/1">a<table><caption><a href="https://example.org/2">b' +
        '<table><tr><th><a href="https://example.org/3">c</a></th></tr></table></a></caption></table></a></p>',
    ],
    [
      'a block in a link through a select',
      '<p><a href="https://example.org/1"><select><option><div><a href="https://example.org/2">x</a>' +
        '</div></option></select></a></p>',
    ],
  ])('survives text built to come out of a sanitiser changed: %s', (_name, hostile) => {
    // Nesting that the browser's parser rearranges, and markup hidden in what looks like text.
    const rendered = html(hostile);
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered).filter((address) => address !== 'a href')).toEqual([]);
    expect(rendered.innerHTML).not.toMatch(/<[^>]*\bonerror/u);
    // Every link of the page has something to see, and holds no link and no block.
    for (const link of rendered.querySelectorAll('a')) {
      expect(link.textContent.trim()).not.toBe('');
      expect([...link.querySelectorAll('*')].map((element) => element.localName)).toEqual([]);
    }
    // Read again from its own HTML, it is the same: nothing waits for a second reading.
    const again = document.createElement('div');
    again.innerHTML = rendered.innerHTML;
    expect(again.innerHTML).toBe(rendered.innerHTML);
  });

  describe('the list is closed', () => {
    // The places that the browser's parser makes an element in: the text itself, a paragraph, a
    // table and its row, a list of options, and SVG and MathML, which some tags break out of.
    const PLACES: readonly ((element: string) => string)[] = [
      (element) => element,
      (element) => `<p>${element}</p>`,
      (element) => `<table>${element}</table>`,
      (element) => `<table><tr>${element}</tr></table>`,
      (element) => `<select>${element}</select>`,
      (element) => `<svg>${element}</svg>`,
      (element) => `<math>${element}</math>`,
      (element) => `<math><mtext>${element}</mtext></math>`,
    ];
    // An address that a link may name, for the tags that show only with one.
    const ADDRESS = 'https://example.org/x';

    it('holds every element of HTML, SVG, and MathML, wherever the parser makes it', () => {
      const names = [...new Set([...HTML_ELEMENTS, ...SVG_ELEMENTS, ...MATHML_ELEMENTS])];
      expect(names.length).toBeGreaterThan(250);
      const kept = new Set<string>();
      for (const name of names) {
        for (const place of PLACES) {
          const text = place(`<${name} href="${ADDRESS}" src="${ADDRESS}">x</${name}>y`);
          const rendered = html(text);
          expect(outsideTheList(rendered), text).toEqual([]);
          for (const element of rendered.querySelectorAll('*')) {
            kept.add(element.localName);
          }
        }
      }
      // And the other way round: every tag of the list is one that a text can hold, so the list
      // of the code is this one, no shorter and no longer.
      expect([...kept].sort()).toEqual([...TAGS].sort());
    });

    it('holds every attribute of HTML, on every tag of the list', () => {
      expect(HTML_ATTRIBUTES.length).toBeGreaterThan(190);
      // A value that every kind of attribute takes: a number, which is a kind of numbering too.
      // One that is there or not has no value.
      const all = HTML_ATTRIBUTES.filter((name) => name !== 'href')
        .map((name) => (name === 'reversed' ? name : `${name}="1"`))
        .join(' ');
      const kept: Record<string, string[]> = {};
      for (const tag of TAGS) {
        for (const place of PLACES.slice(0, 4)) {
          const text = place(`<${tag} href="${ADDRESS}" ${all}>x</${tag}>`);
          const rendered = html(text);
          expect(outsideTheList(rendered), text).toEqual([]);
          for (const element of rendered.querySelectorAll(tag)) {
            kept[tag] = [...new Set([...(kept[tag] ?? []), ...element.getAttributeNames()])].sort();
          }
        }
      }
      expect(kept).toEqual(
        Object.fromEntries([...TAGS].map((tag) => [tag, [...attributesOf(tag)].sort()])),
      );
    });
  });

  it("leaves DOMPurify's own instance as it was, for any other use of it", () => {
    renderMarkdown('[Archi](https://www.archimatetool.com)');
    expect(DOMPurify.sanitize('<a href="https://www.archimatetool.com" class="c">a</a>')).toBe(
      '<a href="https://www.archimatetool.com" class="c">a</a>',
    );
  });
});
