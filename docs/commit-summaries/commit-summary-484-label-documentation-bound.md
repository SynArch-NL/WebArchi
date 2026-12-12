# Commit summary: a label expression renders an object's documentation once, and its result stays within a bound (#484)

## Scope

Issue #484, found in the review of pull request #483 (issue #475): `renderDocumentation` in `packages/core/src/label-expressions.ts` converted an object's documentation to text again for every `${documentation}` in a label expression, and nothing bounded the length of the label that it made. An expression with `${documentation}` 1,000 times on 108 kB of plain documentation took 4.9 s and returned a label of 108 MB; a documentation that holds the expression again was converted in every pass up to the recursion error. This change converts each documentation once per label, and once per read in the app-api, finds the value of a repeated match once, and bounds the text of a label while it renders and the label that it shows. The decision on the bound is recorded in ADR-0022, choice 10.

## Changes

- `packages/core/src/label-expressions.ts`:
  - a rendering of one label carries a cache of the documentation that it converted, by its Markdown, so that each documentation is converted once, whatever the expression repeats, whatever prefix reaches it, and over every pass up to the recursion error;
  - `replaceMatches` finds the replacement of a match that the given text holds again only once: it depends on the match alone, so `${name}`, the properties, `${content}`, and every other renderer repeated 1,000 times look up their object once per pass;
  - every replacement goes through `replaceAllBounded`, the `split` and `join` of before, which stops once the text passes `LABEL_RENDER_LENGTH` (100,000 UTF-16 code units) and cuts it there; `${strength}`, `${accessType}`, and `${viewpoint}` too. An expression longer than that is cut before it renders;
  - the result shows at most `LABEL_LENGTH` (10,000) code units with the mark: a longer one, or one that was cut while it rendered, is its start without half of a surrogate pair, ended by `LABEL_CUT` (an ellipsis).
- `apps/app-api/src/models/reader.ts`: the labels of a view's components (the view's read, the label preview, and the image of a view) and the texts of folders' label expressions in the model tree convert each documentation once per read (`documentationTexts`), however many labels show it.
- `docs/adr/0022-rendered-documentation.md`: choice 10 gets the bound of a label expression's result, chosen and not chosen, and the Consequences name it.

The comparable places were checked. Every label expression is rendered by `renderLabelExpression` of core: the app-api's view labels and folder texts (above), and the read smoke's oracle, which uses the same function. The web renders no label expression itself; it shows the app-api's labels, and its preview of documentation has its own bound (#354). The exports write expressions as they are stored and render none. Archi's `TextRenderer` and `DocumentationRenderer` convert the documentation for every match and bound neither the text nor the label.

Archi sources involved (no new port): `TextRenderer.renderWithExpression` and `DocumentationRenderer.render` in `com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`. Deviations from Archi, with their reason: a label longer than 10,000 characters shows its start and an ellipsis, and a text that grows beyond 100,000 characters while it renders is cut there, so that an expression that repeats a long value, or a value that holds the expression again, cannot make a text of megabytes on the thread that answers every request. A documentation that holds its own expression at the end of a text longer than the bound is therefore cut before the expression and shows its start, where Archi gives the recursion error. Converting each documentation once and finding a repeated match once give Archi's result.

### Choices

1. The length that a label shows.
   **Chosen:** 10,000 code units with the mark, the preview's `PREVIEW_LENGTH` (ADR-0022, #354), cut as the preview cuts: the start, without half of a surrogate pair.
   **Not chosen:** no bound on the result, with the caches alone: 1,000 repeats of a short text still make a long label, and each value inserted grows it. A smaller bound, such as the tree's 256 characters: a label on a view may show a long documentation, which Archi wraps in its figure.
2. How a cut shows.
   **Chosen:** an ellipsis at the end, within the 10,000.
   **Not chosen:** the preview's note below the text: a view and its image draw the label alone. A cut without a mark, which would read as the whole text.
3. The bound while the label renders.
   **Chosen:** 100,000 code units, ten times the label's, so that a long value inside `${if:…}` or `${wordwrap:…}` still renders whole up to that length; a label that was cut on the way ends with the mark.
   **Not chosen:** the label's 10,000 there too, which would show `${if:…}` around a documentation of more than 10,000 characters as text. No bound while rendering: the text of 108 MB would still be made. A bound on each inserted value instead of on the text: 1,000 repeats of a value of the bound still make 10 MB.
4. How often documentation is converted.
   **Chosen:** once per label in core, and once per read in the app-api, by the Markdown of the documentation, so that a `$model{documentation}` on every component of a view is converted once.
   **Not chosen:** once per label alone, which converts a documentation again for every component that shows it. Converting only the start of the documentation: its text may stand behind other text or inside an expression, so where the label's cut falls in it is not known before it renders, and #475 chose to convert the whole text, as Archi does.

## Validation

- `packages/core/test/label-expressions.test.ts`, a new block of seven tests (issue #484): the conversions of a documentation shown 1,000 times and 500 times through `${doc}` and `$view{documentation}` (one each), and of a documentation that shows its expression again (one, up to the recursion error); a long documentation with the expression at its end, cut and stable; the lookups of the concept for `${name}` repeated 1,000 times (fewer than 40); the length and the mark of labels of `${name}`, `${property:k}`, `${properties}`, `${propertiesvalues}`, `${properties:, :k}`, `${content}`, and `${strength}`, each repeated 1,000 times on 108 kB; a value of 90 kB inside `${if:…}`, which renders, and one of 108 kB, which is cut; an expression longer than the bound; a cut that would split a surrogate pair, and a label of exactly the bound, which stays whole. All seven fail on the code before this change.
- `apps/app-api/test/reader.test.ts`: the read of a view whose two labels show 108 kB of paragraphs 100 times each, and the model's purpose, counts markdown-it's parses (two: the documentation and the purpose, for the whole read) and bounds both labels; the read of #475's 100 kB of tables now gives the start of the text and the mark.
- Mutations, each failing the tests named: no cache of documentation in core (two core tests); no cache of a repeated match (the lookups); `split` and `join` without the bound while rendering (five core tests, two by assertion); no cut of the result (six core tests); the reader without its cache per read (the reader's test, with three parses).
- Measured with core alone, on a machine that other work loaded: `${documentation}` 1,000 times on 108 kB, 6 ms; `${name}` 15,000 times, 15 ms; `${documentation}${name}` 4,000 times, 0.26 s; each to a label of 10,000 characters.
- `pnpm check`: passed, 5,671 unit tests with 2 skipped, and 32 performance tests.
- Smoke run on a fresh smoke stack with HealthyData `main` `7befee5`: 169 of 169 integration steps (the read smoke compares every label with core's renderer), and the GUI flow `formatting.spec.ts` (9 tests), which edits label expressions, passed.

## Known limitations and follow-up

- An expression's own length is bounded only by the 100,000 characters while it renders, and each distinct match still copied the whole text, as Archi does. The longest case measured here, `${documentation}${name}` 4,000 times, took 0.26 s, but that is not a bound: the review of the pull request found a 19-character expression over a chain of 6,000 distinct property values that took 44 s for one label (corrected by the review fixes, `commit-summary-484-review-fixes.md`, which bound the work of a label).
- The patterns of `${if:…}` and `${nvl:…}` take time that grows exponentially with a run of `\:` inside them (a run of 26 took several seconds). That is other work than this issue's: it was found while working on it and is reported with the pull request, to become an issue of its own.
