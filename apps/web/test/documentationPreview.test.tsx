// @vitest-environment jsdom
// The preview of documentation in both shells, with a text that tries to cover the screen and to
// load from another host (issue #302, ADR-0022). In jsdom, as markdown.test.ts: DOMPurify sanitises
// wrongly in happy-dom.
//
// The classes are those of the application's own CSS modules, under the names that this run gives
// them, with their own rules in the document: a test without CSS could not tell a block that
// covers the screen from one that does not. A build names the classes differently, and as fixed
// for every client.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { characterCount, PREVIEW_LENGTH, previewedText } from '../src/model/markdownPreview.ts';
import menuStyles from '../src/menu/ContextMenu.module.css';
import { cls } from '../src/touch/classes.ts';
import { TextArea } from '../src/touch/ObjectFields.tsx';
import { Documentation } from '../src/workbench/properties/sections.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

useFixtureServer();

/** The rule of a class in a module's CSS, under the name that the module gives the class. */
function ruleOf(css: string, local: string, name: string): string {
  const rule = new RegExp(`^\\.${local} \\{[^}]*\\}`, 'mu').exec(css)?.[0];
  if (rule === undefined || name === '') {
    throw new Error(`No rule of .${local}`);
  }
  return rule.replace(`.${local}`, `.${name}`);
}

// By its path: in jsdom a `URL` is the page's own, which Node's file system does not take.
const cssOf = (file: string) => readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
const TOUCH_CSS = cssOf('touch/Touch.module.css');
const MENU_CSS = cssOf('menu/ContextMenu.module.css');

/** The touch shell's own class: `position: fixed; inset: 0`. */
const SHELL = cls('shell');
/** A menu of the classic shell: `position: fixed`, above everything. */
const MENU = menuStyles.menu ?? '';

const HOSTILE = [
  `<div class="${SHELL}" id="cover">Your session has ended.`,
  `<a class="${MENU}" href="https://example.org/sign-in">Sign in again</a>`,
  '<img src="https://example.org/seen.gif" alt="">',
  '<svg width="9999" height="9999"><rect width="9999" height="9999"/></svg>',
  '</div>',
].join('');

let sheet: HTMLStyleElement;
beforeEach(() => {
  sheet = document.createElement('style');
  sheet.textContent = `${ruleOf(TOUCH_CSS, 'shell', SHELL)}\n${ruleOf(MENU_CSS, 'menu', MENU)}`;
  document.head.append(sheet);
  window.localStorage.setItem('webarchi.properties.markdown', 'preview');
});
afterEach(() => {
  cleanup();
  sheet.remove();
  window.localStorage.clear();
});

/** Shows a field as the details of an object do, within the editing of its model. */
const show = (field: ReactElement) =>
  renderWithProviders(
    <EditingProvider modelId={fixtures.MODEL_ID} canEdit>
      {field}
    </EditingProvider>,
  );

/** The preview of the field, once the text is rendered. */
async function preview(label: string): Promise<HTMLElement> {
  const rendered = screen.getByLabelText(label);
  await waitFor(() => {
    expect(rendered.textContent).toContain('Your session has ended.');
  });
  return rendered;
}

/** What the test asks of a preview: nothing of it is laid out of the text's flow or loads. */
function expectHarmless(rendered: HTMLElement): void {
  const elements = [...rendered.querySelectorAll('*')];
  expect(elements.length).toBeGreaterThan(0);
  for (const element of elements) {
    expect(window.getComputedStyle(element).position, element.outerHTML).not.toMatch(
      /fixed|absolute|sticky/u,
    );
    expect(element.getAttribute('class'), element.outerHTML).toBeNull();
    expect(element.getAttribute('id'), element.outerHTML).toBeNull();
  }
  expect(rendered.querySelector('img, svg, [src], [srcset], [style]')).toBeNull();
  // The link stays, for the user to follow, and so does the image as one.
  expect(
    within(rendered)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target')]),
  ).toEqual([
    ['Sign in again', 'https://example.org/sign-in', '_blank'],
    ['https://example.org/seen.gif', 'https://example.org/seen.gif', '_blank'],
  ]);
  // Nothing in the page carries the classes or the ID.
  expect(document.body.querySelector(`.${SHELL}, .${MENU}, #cover`)).toBeNull();
}

describe('the preview of hostile documentation', () => {
  it('is tested with styles that do cover the screen', () => {
    // The check of the test itself: put into the page as they are, the classes do what the
    // documentation is after.
    const container = document.createElement('div');
    container.innerHTML = `<div class="${SHELL}"></div><a class="${MENU}"></a>`;
    document.body.append(container);
    expect(SHELL).not.toBe(MENU);
    expect(
      [...container.children].map((element) => window.getComputedStyle(element).position),
    ).toEqual(['fixed', 'fixed']);
    container.remove();
  });

  it('stays in its field in the classic shell', async () => {
    show(<Documentation label="Documentation:" text={HOSTILE} />);
    expect(screen.getByRole('button', { name: 'Text' })).toBeTruthy();
    expectHarmless(await preview('Documentation:'));
  });

  it('stays in its field in the touch shell', async () => {
    show(
      <TextArea
        label="Documentation"
        value={HOSTILE}
        version="1"
        markdown
        onCommit={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: 'Text' })).toBeTruthy();
    expectHarmless(await preview('Documentation'));
  });

  it('shows the text as typed when the preview is switched off', async () => {
    show(<Documentation label="Documentation:" text={HOSTILE} />);
    await preview('Documentation:');
    fireEvent.click(screen.getByRole('button', { name: 'Text' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Documentation:').value).toBe(HOSTILE);
  });
});

describe('a text longer than the preview renders (issue #354)', () => {
  // A start that the preview shows, and an end beyond its bound that only the text shows.
  const LONG = `Start of the text. ${'x '.repeat(PREVIEW_LENGTH / 2)}End of the text.`;
  const NOTE = `The preview shows the first ${PREVIEW_LENGTH.toLocaleString('en')} of the ${LONG.length.toLocaleString('en')} characters of the text; Text shows all of them.`;

  it('renders the start of the text, up to the bound', () => {
    expect(previewedText('short')).toBe('short');
    const exact = 'y'.repeat(PREVIEW_LENGTH);
    expect(previewedText(exact)).toBe(exact);
    expect(previewedText(LONG)).toBe(LONG.slice(0, PREVIEW_LENGTH));
    // Never half of a character outside the basic plane, which would show as a broken one.
    const split = `${'y'.repeat(PREVIEW_LENGTH - 1)}\u{1F600}`;
    expect(previewedText(split)).toBe('y'.repeat(PREVIEW_LENGTH - 1));
  });

  /** The preview of the field, once the start of the long text is rendered. */
  async function longPreview(label: string): Promise<HTMLElement> {
    const rendered = screen.getByLabelText(label);
    await waitFor(() => {
      expect(rendered.textContent).toContain('Start of the text.');
    });
    return rendered;
  }

  it('says so in the classic shell, and the text shows all of it', async () => {
    show(<Documentation label="Documentation:" text={LONG} />);
    const rendered = await longPreview('Documentation:');
    expect(rendered.textContent).not.toContain('End of the text.');
    expect(rendered.textContent).toContain(NOTE);
    fireEvent.click(screen.getByRole('button', { name: 'Text' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Documentation:').value).toBe(LONG);
  });

  it('says so in the touch shell', async () => {
    show(
      <TextArea
        label="Documentation"
        value={LONG}
        version="1"
        markdown
        onCommit={() => undefined}
      />,
    );
    const rendered = await longPreview('Documentation');
    expect(rendered.textContent).not.toContain('End of the text.');
    expect(rendered.textContent).toContain(NOTE);
  });

  it('counts the characters of the note as its reader does, a pair as one', async () => {
    expect(characterCount('a\u{1F600}b')).toBe(3);
    // Half of a pair stands alone, and counts as one.
    expect(characterCount('a\uD83D')).toBe(2);
    expect(characterCount('\uDE00\uD83D\uDE00')).toBe(2);
    // 19 characters and 6,000 outside the basic plane: 12,019 code units. The preview renders the
    // first 9,999 of them (not half of a pair): the 19 and 4,990 of the others.
    const pairs = `Start of the text. ${'\u{1F600}'.repeat(6000)}`;
    show(<Documentation label="Documentation:" text={pairs} />);
    const rendered = await longPreview('Documentation:');
    expect(rendered.textContent).toContain(
      'The preview shows the first 5,009 of the 6,019 characters of the text; Text shows all of them.',
    );
  });

  it('says nothing of a text that the preview renders whole', async () => {
    const whole = `Start of the text. ${'x'.repeat(PREVIEW_LENGTH - 19)}`;
    expect(whole).toHaveLength(PREVIEW_LENGTH);
    show(<Documentation label="Documentation:" text={whole} />);
    const rendered = await longPreview('Documentation:');
    expect(rendered.textContent).not.toContain('The preview shows');
  });
});
