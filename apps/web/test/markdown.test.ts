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
