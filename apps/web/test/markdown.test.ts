// @vitest-environment jsdom
// DOMPurify sanitises wrongly in happy-dom (it keeps <script>), so this runs in jsdom, which
// DOMPurify is tested against.

import { describe, expect, it } from 'vitest';

import { renderMarkdown } from '../src/markdown.ts';

const html = (markdown: string) => {
  const container = document.createElement('div');
  container.innerHTML = renderMarkdown(markdown);
  return container;
};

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
  });

  it('keeps harmless HTML and removes what could run, and opens links in a new tab', () => {
    const rendered = html(
      '<b>bold</b> <script>alert(1)</script><img src="x.png" onerror="alert(2)"> ' +
        '[link](javascript:alert(3)) [Archi](https://www.archimatetool.com)',
    );
    expect(rendered.querySelector('b')?.textContent).toBe('bold');
    expect(rendered.querySelector('script')).toBeNull();
    expect(rendered.querySelector('img')?.hasAttribute('onerror')).toBe(false);
    const links = [...rendered.querySelectorAll('a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://www.archimatetool.com',
    ]);
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('removes styles and forms, which could pose as part of the workbench', () => {
    const rendered = html(
      '<div style="position:fixed;inset:0;z-index:9999" id="root">' +
        '<style>body { display: none }</style>' +
        '<form action="https://example.com/"><label>Password <input name="password"></label>' +
        '<textarea></textarea><select><option>a</option></select><button>Sign in</button></form>' +
        'Text</div>',
    );
    const div = rendered.querySelector('div');
    expect(div?.hasAttribute('style')).toBe(false);
    expect(div?.getAttribute('id')).toBe('user-content-root');
    for (const tag of ['style', 'form', 'label', 'input', 'textarea', 'select', 'button']) {
      expect(rendered.querySelector(tag), tag).toBeNull();
    }
    expect(div?.textContent).toContain('Text');
  });
});

/**
 * The inputs of markdown-it's advisories, as the app-api's test of the documentation's text has
 * them: an unclosed link title (GHSA-gfr2-rv44-r23c) and, with HTML enabled, the four HTML openers
 * without their end (GHSA-vfgh-jcmw-g37q). With 15.0.2 each took between 6 and 20 s, in which the
 * browser's tab did nothing else; with 15.0.3 at most 0.7 s, growing with the length.
 */
const ADVISORY_INPUTS = [
  ['an unclosed title', '[a]: /u "' + 'x\n'.repeat(200_000)],
  ['unclosed comments', 'x ' + '<!--'.repeat(64_000)],
  ['unclosed processing instructions', 'x ' + '<?x'.repeat(128_000)],
  ['unclosed declarations', 'x ' + '<!A'.repeat(64_000)],
  ['unclosed CDATA sections', 'x ' + '<![CDATA['.repeat(64_000)],
] as const;

describe('documentation that markdown-it once took quadratic time for', () => {
  it.each(ADVISORY_INPUTS)('renders %s within 2 s', (_name, source) => {
    const started = performance.now();
    renderMarkdown(source);
    // The bound of the app-api's test, the budget of a view's opening (development agreements §9):
    // the web has no budget of its own for showing documentation.
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
