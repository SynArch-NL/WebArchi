# Commit summary: a label expression's conditions match in linear time (#500)

## Scope

The regular expressions of `${if:…}`, `${if:…:…}` and `${nvl:…}` backtracked exponentially on a run of the escaped colon `\:`: a label expression `${if:x:` with 26 of them took 1.2 s, and a documentation of 30 of them under `${if:${documentation}:a}` 15 s, inside one match, which neither a label's work bound nor a read's budget (#484) counts. This workset makes them match in linear time with the same matches, and checks the other patterns of the label renderers for the same defect.

## Cause

The text of these patterns, `(?:\\:|NOT_START ACCEPTED_CHAR)*`, takes an escaped colon as its first alternative, and `ACCEPTED_CHAR`, `(?:[^:}\\]|\\:|\\\\)`, takes it again. A run of n escaped colons therefore matches in 2^n ways, and when the expression does not close, a backtracking engine tries each of them. Archi's `IfRenderer` has the same patterns, and Java's `java.util.regex` is a backtracking engine too, so Archi shows the same behaviour (read from the source; not measured, as no Java runtime was used).

## Changes

- `packages/core/src/label-patterns.ts` (new): the patterns of the label renderers, moved out of `label-expressions.ts` unchanged but one, so that their tests can reach them; the package's entry does not export them. `ACCEPTED_CHAR` no longer takes `\\:`. The text then matches the same strings with the same groups: the lookahead `NOT_START` before `ACCEPTED_CHAR` never fails at a backslash (an expression starts with `$`), so both alternatives matched the same two characters at the same place, and the first was always tried first; dropping the second removes only the repeated tries. At each position at most one alternative of the text can go on, so a text ends after one scan.
- `packages/core/src/label-expressions.ts`: imports the patterns. The comment of `LABEL_READ_WORK` no longer names #500 as a gap of the read's budget.
- `docs/adr/0022-rendered-documentation.md`, choice 10: the backtracking is recorded as fixed, no longer as an exception to the time that the budget stands for. The exception of the connection prefixes (#501) stays.
- The comparable places: every other pattern of the renderers (name, documentation, type, specialization, the four of properties, content, word wrap) has, at each position, one alternative that can go on, and its repetitions stop at the start of the next expression, so a scan of the text from each start ends at the next start. A probe of each pattern over texts of 50,000 to 100,000 characters at their edges (runs of `$`, `${`, starts of each expression without an end, separators, backslashes) took under 20 ms each; the new test keeps those texts. The web has no patterns of its own: its label preview asks the app-api, which renders with this package.

## Deviation from Archi

`ACCEPTED_CHAR` of Archi's `IfRenderer` takes `\\:`; ours does not. The matches are the same (the differential test below); the reason is the exponential time.

## Archi sources read

In `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`: `IfRenderer.java` (`acceptedChar`, `textWithoutExpressions`, the three patterns), `ITextRenderer.java` (`allPrefixesGroup`), `PropertiesRenderer.java`, `WordWrapRenderer.java`, `NameRenderer.java`, `DocumentationRenderer.java`, `TypeRenderer.java`, `SpecializationRenderer.java`, and `TextContentRenderer.java`.

## Tests

- `packages/core/test/label-patterns.test.ts` (new):
  - Archi's three patterns, as `IfRenderer` builds them, against ours: the same matches, with their places and groups, on ordinary expressions (those of Archi's tests and this repository's, with escapes and nesting; 11 matches) and on 20,000 random texts of expressions and pieces (`fast-check`; some 5,500 matches), short enough that Archi's patterns end.
  - Ours on runs of 5,000 escaped colons, with and without an end, in each part of each pattern.
  - Every pattern of the renderers on the texts of the probe above, which find no match.
- `packages/core/test/label-expressions.test.ts`: the renderer on runs of 5,000 escaped colons in `${if:…}`, `${if:…:…}` and `${nvl:…}`, open and closed, and on the review's documentation of them under `${if:${documentation}:a}`.
- The bound is the size of the text, not a time: with Archi's `ACCEPTED_CHAR` back, the run of 5,000 does not end, so the tests do not end either (both stopped at 60 s, where they take milliseconds now). Mutations tried: `\\:` put back in `ACCEPTED_CHAR` (both run tests do not end); `\\\\` dropped from it (the two differential tests fail); `[^:}\\]` made `[^:}]`, which takes a lone backslash (the tests do not end).

## Validation

- `packages/core`: 533 unit tests passed; typecheck and ESLint of the changed files passed; `pnpm docs:check` passed.
- `pnpm check` passed: 5,726 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run, and no HealthyData commit used: the change is inside `packages/core`'s patterns, whose matches are unchanged (the differential test), and the read of the app-api does not change. CI runs the smoke suite.

## Known limitations

- The renderers' patterns still scan from each start that the regular expression engine tries, and the work count of #484 counts the characters of a scan as the renderers see them, not the steps of the engine; with linear patterns these stay in proportion.
- The connection prefixes filter the relationships of a read without counting it (#501).
