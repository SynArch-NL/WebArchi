// The screens that load their code when they are first shown (#328): every `lazy` of the web app
// takes its import through `loaded` (ErrorBoundary.tsx), which makes a refused import the error
// for which the boundary offers to reload the page. A `lazy` without it gets "Try again" and
// "All models" for code that could not be loaded, which can never help, and no component test
// shows that: it would need the real screen's import to be refused.
//
// The calls are read from the compiler's syntax tree, as `styles.test.ts` reads those of `cls`.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../src');
const files = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((file) => /\.tsx?$/.test(file))
  .map((file) => ({
    file: relative('.', join('src', file)),
    text: readFileSync(join(SRC, file), 'utf8'),
  }));

const isCallOf = (node: ts.Node, name: string): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  ((ts.isIdentifier(node.expression) && node.expression.text === name) ||
    (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name));

/**
 * The calls of `lazy` in a source: of each the imports that are the argument of `loaded` and
 * those that are not.
 */
function lazyCallsIn(text: string): { readonly wrapped: string[]; readonly bare: string[] }[] {
  const source = ts.createSourceFile('source.tsx', text, ts.ScriptTarget.Latest, true);
  const calls: { wrapped: string[]; bare: string[] }[] = [];
  const importsOf = (node: ts.Node, call: { wrapped: string[]; bare: string[] }): void => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const isWrapped = isCallOf(node.parent, 'loaded') && node.parent.arguments[0] === node;
      (isWrapped ? call.wrapped : call.bare).push(node.arguments[0]?.getText(source) ?? '');
    }
    ts.forEachChild(node, (child) => {
      importsOf(child, call);
    });
  };
  const visit = (node: ts.Node): void => {
    if (isCallOf(node, 'lazy')) {
      const call = { wrapped: [], bare: [] };
      node.arguments.forEach((argument) => {
        importsOf(argument, call);
      });
      calls.push(call);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

describe("the screens that load their code when first shown ('lazy')", () => {
  const calls = files.flatMap(({ file, text }) =>
    lazyCallsIn(text).map((call) => ({ file, ...call })),
  );

  it('reads of a call whether its import goes through `loaded`', () => {
    expect(
      lazyCallsIn(
        [
          "const A = lazy(() => loaded(import('./A.tsx')).then((module) => ({ default: module.A })));",
          "const B = lazy(() => import('./B.tsx'));",
          "const C = React.lazy(() => import('./C.tsx').then((module) => ({ default: module.C })));",
          "const D = lazy(() => loaded(other(import('./D.tsx'))));",
          'const E = lazy(load);',
          "const notLazy = () => import('./F.ts');",
        ].join('\n'),
      ),
    ).toEqual([
      { wrapped: ["'./A.tsx'"], bare: [] },
      { wrapped: [], bare: ["'./B.tsx'"] },
      { wrapped: [], bare: ["'./C.tsx'"] },
      { wrapped: [], bare: ["'./D.tsx'"] },
      { wrapped: [], bare: [] },
    ]);
  });

  it('finds the screens at all', () => {
    expect(calls.map(({ file, wrapped }) => `${file}: ${wrapped.join(', ')}`).sort()).toEqual([
      "src/App.tsx: './admin/AdminUsers.tsx'",
      "src/App.tsx: './touch/TouchShell.tsx'",
      "src/App.tsx: './workbench/Workbench.tsx'",
      "src/touch/TouchShell.tsx: './TouchAdmin.tsx'",
    ]);
  });

  it('takes every import of a screen through `loaded`', () => {
    expect(
      calls.flatMap(({ file, bare }) => bare.map((path) => `${file}: ${path}`)),
      'write lazy(() => loaded(import(…)))',
    ).toEqual([]);
  });

  it('names its import where it stands, so that it can be held', () => {
    // A `lazy` whose import is behind a name (`lazy(load)`) cannot be read here.
    expect(
      calls
        .filter(({ wrapped, bare }) => wrapped.length + bare.length !== 1)
        .map(({ file }) => file),
    ).toEqual([]);
  });
});
