// The stylesheets against the code that uses them (#328): a custom property that a stylesheet
// reads is defined somewhere, and one that is defined is read; a class that the touch shell asks
// of its stylesheet by name (`cls`) is in it. A missing one of either shows nothing at all in a
// test of a component: the property computes to nothing, and the class is an empty string.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../src');
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((file) => /\.(css|ts|tsx)$/.test(file))
  .map((file) => ({
    file: relative('.', join('src', file)),
    text: readFileSync(join(SRC, file), 'utf8'),
  }));
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Where each name of `pattern`'s first group occurs. */
function occurrences(pattern: RegExp, only: (file: string) => boolean): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const { file, text } of files) {
    if (!only(file)) {
      continue;
    }
    const source = file.endsWith('.css') ? withoutComments(text) : text;
    for (const match of source.matchAll(pattern)) {
      const name = match[1] ?? '';
      found.set(name, [...(found.get(name) ?? []), file]);
    }
  }
  return found;
}

describe('the custom properties of the stylesheets', () => {
  const isCss = (file: string) => file.endsWith('.css');
  // A stylesheet defines a property by a declaration; a component by an inline style
  // (`'--name': value`) or `setProperty('--name', …)`.
  const defined = new Set([
    ...occurrences(/(--[a-zA-Z][\w-]*)\s*:/g, isCss).keys(),
    ...occurrences(/['"](--[a-zA-Z][\w-]*)['"]\s*[:,\]]/g, (file) => !isCss(file)).keys(),
  ]);
  const used = occurrences(/var\(\s*(--[a-zA-Z][\w-]*)/g, () => true);

  it('finds the properties at all', () => {
    expect(defined.has('--color-accent')).toBe(true);
    expect(used.has('--color-accent')).toBe(true);
  });

  it('reads no property that nothing defines, with a fallback or without', () => {
    const missing = [...used].filter(([name]) => !defined.has(name));
    expect(missing).toEqual([]);
  });

  it('defines no property that nothing reads', () => {
    expect([...defined].filter((name) => !used.has(name))).toEqual([]);
  });
});

describe("the classes that the touch shell asks of its stylesheet by name ('cls')", () => {
  const css = withoutComments(readFileSync(join(SRC, 'touch/Touch.module.css'), 'utf8'));
  // The classes of the selectors: what stands before a block, without the blocks' declarations.
  const classes = new Set(
    [...css.matchAll(/([^{};]+)\{/g)].flatMap((selector) =>
      [...(selector[1] ?? '').matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((match) => match[1] ?? ''),
    ),
  );
  /** The arguments of every call of `cls` in a source: the text up to its closing bracket. */
  const calls = (text: string): string[] => {
    const found: string[] = [];
    for (const match of text.matchAll(/\bcls\(/g)) {
      let depth = 1;
      let end = match.index + match[0].length;
      while (depth > 0 && end < text.length) {
        const char = text[end];
        depth += char === '(' ? 1 : char === ')' ? -1 : 0;
        end += 1;
      }
      found.push(text.slice(match.index + match[0].length, end - 1));
    }
    return found;
  };
  const asked = files
    .filter(({ file }) => /\.tsx?$/.test(file))
    .flatMap(({ file, text }) => calls(text).map((call) => ({ file, call })));

  it('finds the classes and the calls at all', () => {
    expect(classes.has('shell')).toBe(true);
    expect(asked.length).toBeGreaterThan(300);
  });

  it('names only classes that the stylesheet has', () => {
    const missing = asked.flatMap(({ file, call }) =>
      [...call.matchAll(/'([^']*)'/g)]
        .map((match) => match[1] ?? '')
        .filter((name) => !classes.has(name))
        .map((name) => `${file}: ${name}`),
    );
    expect(missing).toEqual([]);
  });

  it('builds only names that begin as a class of the stylesheet does', () => {
    // A name built from a value, as the mark of a layer (`layer-${id}`).
    const missing = asked.flatMap(({ file, call }) =>
      [...call.matchAll(/`([^`$]*)\$\{/g)]
        .map((match) => match[1] ?? '')
        .filter((prefix) => ![...classes].some((name) => name.startsWith(prefix)))
        .map((prefix) => `${file}: ${prefix}…`),
    );
    expect(missing).toEqual([]);
  });
});
