# Commit summary: the third review fixes of the machine-checked rules (#332)

## Scope

The fixes of the third review of pull request #399 (#332), of the head after the second review's fixes. Reviewers per angle gave two candidates to a separate reviewer who tried to refute each: both held, as P3 (one was proposed as P2), none was refuted. This commit fixes both, and the same defect in the comparable guard of the rule on the browser's storage.

## Changes, per finding

- **A disable comment that quoted the rule's name was not seen (P3).** ESLint takes `/* eslint-disable 'webarchi/no-unknown-cast' */` and `// eslint-disable-next-line "max-lines-per-function"` as switching the rule off, as its list parser strips one pair of quotes around each name, while the guard of `scripts/lib/lint-listing.test.mjs` kept the quotes and so neither refused the block comment nor counted the line comment or asked for its reason.
- **A configuration comment that wrote the rule's name with a JSON escape was not seen (P3).** ESLint reads `/* eslint "webarchi/no-unknown-cast": "off" */` as switching the rule off for the file, while the guard looked for the name as it is in the raw text.
- **The fix of both.** The guard no longer matches text: a new module, `scripts/lib/eslint-directives.mjs`, reads the directive comments of a source as ESLint does. ESLint's own source code object names the comments that are directives (`getInlineConfigNodes`), and each is parsed by `ConfigCommentParser` of `@eslint/plugin-kit` (`parseDirective`, `parseListConfig` for a disable comment, `parseJSONLikeConfig` for a configuration), the parser that ESLint uses for them. A comment that ESLint does not read is no longer found either: a line comment `// eslint-disable` or `// eslint <rule>: "off"`, which ESLint ignores, so the case of the listing test that expected `// eslint-disable` in a `.tsx` file to count as a block comment now uses a block comment. A configuration that ESLint cannot read fails the guard with its file and line, as it fails the lint.
- **The comparable place.** The guard of the rule on the browser's storage in `scripts/lib/architecture-rules.test.mjs` (#301) matched the same text with regular expressions and missed the same comments; it now uses the same module. It also no longer takes a directive's text inside a string for a comment.

### A choice to look at

**Chosen:** `@eslint/plugin-kit` is loaded from where ESLint loads it (a `require` made from ESLint's own entry), so the parser is the very copy that the installed ESLint uses and cannot drift from it, and no dependency is added. **Not chosen:** adding `@eslint/plugin-kit` to the repository's `devDependencies`, which gives its types but can resolve to another version than ESLint's; refusing every configuration comment in the linted files, which the first finding (a disable comment in quotes) would still pass.

## Validation

- Targeted: `scripts/lib/lint-listing.test.mjs` (19) and `scripts/lib/architecture-rules.test.mjs` (20) pass; `pnpm typecheck:scripts`, ESLint, and Prettier on the changed scripts pass.
- New cases: a quoted name in a block comment and in a comment for the next line, and an escaped name in a configuration, in both guards; each fails with the guard of the previous commit. Two temporary sources in `apps/app-api/src`, one with `/* eslint-disable 'webarchi/no-unknown-cast' */` and one with the escaped configuration, each above a cast through `unknown`, made three tests of the listing fail (refused, no reason, counted); before this commit, ESLint passed both and the listing test did too.
- `pnpm check` in full passed: 352 test files, with 5,115 tests passed and 2 skipped, and the performance budgets (20).
- No smoke run: no runtime code, contract, or GUI flow changed. No HealthyData commit was used.

## Known limitations and follow-up

- The guards use a method of ESLint's source code object that its types do not declare (`getInlineConfigNodes`); the module fails with a message when an update of ESLint removes it.
