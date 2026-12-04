// @vitest-environment jsdom
// DOMPurify sanitises wrongly in happy-dom (it keeps <script>), so this runs in jsdom, which
// DOMPurify is tested against.
//
// What documentation may show is a closed list (ADR-0022, issue #302), so the tests ask two things
// of every hostile text: that nothing outside the list is left, and that what the text tried is
// gone. The list is written out here, apart from the one in the code.

import DOMPurify from 'dompurify';
import { describe, expect, it } from 'vitest';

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

/** The attributes that a tag may hold; a link gets its target and `rel` from the rendering. */
const attributesOf = (tag: string): readonly string[] =>
  tag === 'a' ? ['href', 'title', 'target', 'rel'] : tag === 'ol' ? ['title', 'start'] : ['title'];

/** Every tag and attribute of rendered documentation that is not on the list. */
function outsideTheList(rendered: Element): string[] {
  const found: string[] = [];
  for (const element of rendered.querySelectorAll('*')) {
    const tag = element.localName;
    if (!TAGS.has(tag) || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      found.push(`<${tag}>`);
    }
    for (const name of element.getAttributeNames()) {
      // DOMPurify empties an `is` and leaves it: without the attribute, the browser would write the
      // name that the element was made with into its HTML again. An empty one names no element.
      const emptied = name === 'is' && element.getAttribute(name) === '';
      if (!attributesOf(tag).includes(name) && !emptied) {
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
    expect([...rendered.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
      null,
      null,
    ]);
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
        'accesskey="s" autofocus dir="rtl" lang="en" slot="s" is="x-y" part="p" ' +
        'exportparts="p" translate="no" spellcheck="true" nonce="n" itemprop="p">span</span>\n\n' +
        '<table background="https://example.org/t.png" bgcolor="red" width="9999" border="9" ' +
        'align="right" cellpadding="99"><tr><td background="https://example.org/c.png" ' +
        'colspan="2" nowrap height="9999">cell</td></tr></table>\n\n' +
        '<ol type="A" reversed start="7"><li value="3">item</li></ol>',
    );
    expect(rendered.querySelector('div')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('p')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('span')?.getAttributeNames()).toEqual(['is']);
    expect(rendered.querySelector('span')?.getAttribute('is')).toBe('');
    expect(rendered.querySelector('table')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('td')?.getAttributeNames()).toEqual([]);
    expect(rendered.querySelector('ol')?.getAttributeNames()).toEqual(['start']);
    expect(rendered.querySelector('td')?.textContent).toBe('cell');
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered)).toEqual([]);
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
      const links = [...rendered.querySelectorAll('a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        'https://www.archimatetool.com',
        'https://example.org/',
        'HTTP://example.org/',
        null,
      ]);
      for (const link of links.slice(0, 3)) {
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      }
      expect(links[3]?.getAttributeNames()).toEqual([]);
      expect(outsideTheList(rendered)).toEqual([]);
    });

    it('names a web address or a mail address in full; any other address is left out', () => {
      const rendered = html(
        '[web](https://example.org/a?b=c#d) [mail](mailto:mail@example.org) ' +
          '[relative](/api/models) [path](other/page) [fragment](#top) [host](//example.org/a) ' +
          '<a href="http:example.org">no slashes</a> <a href="https:\\\\example.org">backslashes</a> ' +
          '<a href="ftp://example.org/a">ftp</a> <a href="tel:+31201234567">tel</a> ' +
          '<a href="file:///etc/hosts">file</a> <a href="data:text/html,x">data</a> ' +
          '<a href="blob:https://example.org/1">blob</a> <a href="vbscript:x">vbscript</a>',
      );
      expect(
        [...rendered.querySelectorAll('a')].map((link) => [
          link.textContent,
          link.getAttribute('href'),
        ]),
      ).toEqual([
        ['web', 'https://example.org/a?b=c#d'],
        ['mail', 'mailto:mail@example.org'],
        ['relative', null],
        ['path', null],
        ['fragment', null],
        ['host', null],
        ['no slashes', null],
        ['backslashes', null],
        ['ftp', null],
        ['tel', null],
        ['file', null],
        ['data', null],
        ['blob', null],
        ['vbscript', null],
      ]);
      expect(outsideTheList(rendered)).toEqual([]);
    });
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
  ])('survives text built to come out of a sanitiser changed: %s', (_name, hostile) => {
    // Nesting that the browser's parser rearranges, and markup hidden in what looks like text.
    const rendered = html(hostile);
    expect(outsideTheList(rendered)).toEqual([]);
    expect(addresses(rendered).filter((address) => address !== 'a href')).toEqual([]);
    expect(rendered.innerHTML).not.toMatch(/<[^>]*\bonerror/u);
    // Read again from its own HTML, it is the same: nothing waits for a second reading.
    const again = document.createElement('div');
    again.innerHTML = rendered.innerHTML;
    expect(again.innerHTML).toBe(rendered.innerHTML);
  });

  it("leaves DOMPurify's own instance as it was, for any other use of it", () => {
    renderMarkdown('[Archi](https://www.archimatetool.com)');
    expect(DOMPurify.sanitize('<a href="https://www.archimatetool.com" class="c">a</a>')).toBe(
      '<a href="https://www.archimatetool.com" class="c">a</a>',
    );
  });
});
