// The stylesheets against the code that uses them (#328): a custom property that a stylesheet
// reads is defined somewhere, and one that is defined is read; a class that the touch shell asks
// of its stylesheet by name (`cls`) is in it. A missing one of either shows nothing at all in a
// test of a component: the property computes to nothing, and the class is an empty string.
//
// The stylesheets are read as text and the calls of `cls` from the compiler's syntax tree. So a
// call names its classes where it stands: as a text, a text built from a value, `undefined`, or
// a choice between those. Any other argument, as a constant that holds the name, is refused
// here, because its class could not be held against the stylesheet. The properties are held
// across all stylesheets together, not per element that would inherit them.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';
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

/** A declaration of a custom property in a stylesheet: after `{` or `;`, so no part of a selector. */
const DECLARED = /[{;]\s*(--[a-zA-Z][\w-]*)\s*:/g;

describe('the custom properties of the stylesheets', () => {
  const isCss = (file: string) => file.endsWith('.css');
  // A stylesheet defines a property by a declaration; a component by an inline style
  // (`'--name': value`) or `setProperty('--name', …)`.
  const defined = new Set([
    ...occurrences(DECLARED, isCss).keys(),
    ...occurrences(/['"](--[a-zA-Z][\w-]*)['"]\s*[:,\]]/g, (file) => !isCss(file)).keys(),
  ]);
  const used = occurrences(/var\(\s*(--[a-zA-Z][\w-]*)/g, () => true);

  it('finds the properties at all', () => {
    expect(defined.has('--color-accent')).toBe(true);
    expect(used.has('--color-accent')).toBe(true);
  });

  it('takes a modifier class with a pseudo-class as no definition', () => {
    const names = (css: string) => [...css.matchAll(DECLARED)].map((match) => match[1]);
    expect(names('.status--ok:hover { color: red; }\n.a--b :focus{--c:1;--d : 2}')).toEqual([
      '--c',
      '--d',
    ]);
    expect(names(':root {\n  --color-accent: blue;\n}')).toEqual(['--color-accent']);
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
  /**
   * What the calls of `cls` in a source ask: the names written out, the beginnings of the names
   * built from a value, and the arguments that are neither, which cannot be checked.
   */
  const askedIn = (text: string) => {
    const names: string[] = [];
    const prefixes: string[] = [];
    const unchecked: string[] = [];
    const source = ts.createSourceFile('source.tsx', text, ts.ScriptTarget.Latest, true);
    const argument = (node: ts.Expression): void => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        names.push(node.text);
      } else if (ts.isTemplateExpression(node)) {
        prefixes.push(node.head.text);
      } else if (ts.isConditionalExpression(node)) {
        // The condition names no class, whatever texts it compares.
        argument(node.whenTrue);
        argument(node.whenFalse);
      } else if (ts.isParenthesizedExpression(node)) {
        argument(node.expression);
      } else if (!(ts.isIdentifier(node) && node.text === 'undefined')) {
        unchecked.push(node.getText(source));
      }
    };
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        if (node.expression.text === 'cls') {
          node.arguments.forEach(argument);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return { names, prefixes, unchecked };
  };
  const asked = files
    .filter(({ file }) => /\.tsx?$/.test(file))
    .map(({ file, text }) => ({ file, ...askedIn(text) }));
  const each = (kind: 'names' | 'prefixes' | 'unchecked') =>
    asked.flatMap((source) => source[kind].map((name) => ({ file: source.file, name })));

  it('finds the classes and the calls at all', () => {
    expect(classes.has('shell')).toBe(true);
    expect(each('names').length).toBeGreaterThan(300);
    expect(each('prefixes').length).toBeGreaterThan(0);
  });

  it('reads of a call the names it can give, and what it cannot check', () => {
    expect(
      askedIn(
        [
          "const a = cls('one', on ? 'two' : undefined, `layer-${id}`);",
          "const b = cls(String(x) === 'true' ? ('three') : kind === 'k' ? `four` : 'five');",
          "const NAME = 'six'; const c = <p className={cls(NAME, names.seven, pick('eight'))} />;",
        ].join('\n'),
      ),
    ).toEqual({
      names: ['one', 'two', 'three', 'four', 'five'],
      prefixes: ['layer-'],
      unchecked: ['NAME', 'names.seven', "pick('eight')"],
    });
  });

  it('names only classes that the stylesheet has', () => {
    const missing = each('names')
      .filter(({ name }) => !classes.has(name))
      .map(({ file, name }) => `${file}: ${name}`);
    expect(missing).toEqual([]);
  });

  it('builds only names that begin as a class of the stylesheet does', () => {
    // A name built from a value, as the mark of a layer (`layer-${id}`).
    const missing = each('prefixes')
      .filter(({ name }) => ![...classes].some((known) => known.startsWith(name)))
      .map(({ file, name }) => `${file}: ${name}…`);
    expect(missing).toEqual([]);
  });

  it('asks for no class in a way that cannot be held against the stylesheet', () => {
    // A name behind a constant or a call: write it in the call of `cls` itself.
    expect(each('unchecked').map(({ file, name }) => `${file}: ${name}`)).toEqual([]);
  });
});
