# Commit summary: the repository waits for TypeScript 7.1

Closes #140.

## Scope

#140 asks to move to TypeScript 7 (npm's latest is 7.0.2, with the compiler rewritten natively) when the tools support it, or to record why it waits and until when. It waits. This workset records the assessment in the decision table of `docs/adr/README.md` and in `docs/technology-choices.md`; no code or dependency changes.

## Assessment

A trial moved every package to `typescript` 7.0.2 (`pnpm update -r --latest typescript`) and ran the checks of `pnpm check`. The trial was reverted.

| Part | On TypeScript 7.0.2 |
| --- | --- |
| `tsc -b`, the project references | One error in all packages: TS1516, "A character class range must not be bounded by another character class", in `xmlText` of `packages/editing/src/text.ts`. Its class, `[^\t\n\r -\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]` as written here with escapes, has U+D7FF, U+E000, and U+FFFD as the characters themselves in the source. JavaScript accepts it; written with the escapes `\uD7FF`, `\uE000`, and `\uFFFD`, it passes both versions. |
| typescript-eslint 8.73 | Refuses to load: "typescript-eslint does not support TS 7.0". Its peer range is `>=4.8.4 <6.1.0`, and its support is tracked for TypeScript 7.1 (typescript-eslint/typescript-eslint#10940). |
| dependency-cruiser | Warns that 7.0's API lacks what it needs, and would miss TypeScript sources; it supports `>=7.1.0 <8.0.0`. |
| `@hey-api/openapi-ts` 0.99.0 | Fails to load (`ts.SyntaxKind` is undefined), so `pnpm generate:check` and the two test files that load it fail. Its build of 2026-09-30 on the `next` tag generates with TypeScript 7 (#157). |
| Vitest, the Vite build | Pass: they do not compile with `tsc`. All other unit tests pass. |
| The editors' language service | Not assessed: TypeScript 7 brings its own, which matters only once the repository runs it. |

Running the tools side by side with a TypeScript 6 for their API, as TypeScript 7's announcement offers, would keep two compilers in the repository for the checks that matter most (lint and the dependency rules). It is not taken: the gap is expected to close with TypeScript 7.1, and the repository stays a major behind until then on purpose.

The repository therefore stays on TypeScript 6.0 until typescript-eslint, dependency-cruiser, and `@hey-api/openapi-ts` all support a TypeScript 7, which is expected with 7.1. The move then also writes `xmlText`'s character class with escapes.

## Changes

- `docs/adr/README.md`: a row "TypeScript 7" in the decision table.
- `docs/technology-choices.md`: the language settings name TypeScript 6.0 and why 7 waits.

## Archi

Nothing ported.

## Validation

- The trial above on TypeScript 7.0.2: `pnpm -r typecheck`, `eslint .`, `pnpm depcruise`, `pnpm test`, `pnpm -r build`, and `pnpm generate:check`.
- After reverting it: `pnpm check` on TypeScript 6.0.3. No smoke run: documentation only.

## Known limitations and follow-up

- The move to TypeScript 7.1, with the escapes in `xmlText`, is issue [#163](https://github.com/SynArch-NL/WebArchi/issues/163).
