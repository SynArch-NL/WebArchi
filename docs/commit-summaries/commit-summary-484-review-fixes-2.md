# Commit summary: the second review fixes of the bound of a label expression (#484)

## Scope

The fixes for the second review of the pull request of issue #484. After the refutation, six findings held: one P2 and five P3. This workset fixes five of them; the sixth predates this change and is issue #499.

## Findings and what changed

- **The work bound was per label, so a read cost the number of labels times it (P2).** The review gave a concept its chain of 6,000 × 9 properties and 200 figures in a view the expression `${propertiesvalues}`: each label stayed within its own bound, and the read took 13.9 s on the thread that answers every request. Now the labels of one read share a work of their own, `LABEL_READ_WORK`, four times `LABEL_WORK` (128 million characters). The app-api's reader makes one `labelBudget()` per read of a view's labels (`viewLabels`, which the view, the label preview, and the image of a view use) and per read of the labels of a folder's objects in the model tree (`folderRenderedTexts`), and passes it in `LabelOptions.budget`. A label rendered after the read has spent it gives `LABEL_ERROR`. The review's 200 labels now take about a second: the first 11 render to the recursion error, the rest give the error text. 10,000 labels of a name and a documentation of 400 characters take about 104 million characters, in 0.2 s, most of the budget, not far below it as this summary said first: the third review of the pull request found legitimate large reads that the budget turned into error texts, and `commit-summary-484-review-fixes-3.md` raises it.
- **A long value with a `$` was scanned whole before the build (P3).** `replaceMatches` expanded every distinct replacement that holds a `$` before the text was built, each over its whole length. A documentation of 12 MB holding `Costs $5.` under `${doc} ${documentation}` spent 36 million characters and gave the error text. Now:
  - a replacement is expanded only when a build first reaches it, and kept (`Expansions`), so one beyond the bound costs nothing; the expansions that wait for later ones are kept on a stack of their own, not on the call stack, so a long chain cannot overflow it;
  - a replacement is expanded from its first `BUILD_LENGTH` code units only (the bound and the 64 units after it that the cut looks at), and one that is longer marks the text as cut when it goes in;
  - a value goes into a text only as far as `BUILD_LENGTH` (`append`, in every build and join).

  The review's three cases (the 12 MB documentation, 40 properties of 1 MB, and 350 of 95 kB) now show their start with the ellipsis, at about 2 to 2.3 million characters of work.
- **The comment on `LABEL_WORK` was wrong about time and scans (P3).** It said a label within the bound takes some tens of milliseconds and that each of sixteen scans reads at most the bound. It now says that each scan, and each value that a scan expands, reads at most the bound and a little more, and that the time of a character depends on its matches: the chain's 10 million characters took 0.1 to 0.15 s, so a label at the bound may take some tenths of a second.
- **The grapheme-safe cut split flags (P3).** Regional indicators pair from the start of their run, so a window that started at the second indicator of a flag paired them the other way. `startOf` now moves the window's start back off the second half of a surrogate pair, and off the second indicator of a flag by counting the indicators before it in their run (`windowStart`). A note of `a` followed by 3,000 flags now shows 2,499 whole flags. ADR-0022 choice 10 now says that a flag stays whole and that a cluster longer than 64 code units is still cut between code points.
- **No test held the cache of `targetOf` (P3).** A new test renders 1,000 distinct matches of one prefix, `${property:k0}` to `${property:k999}`, and counts the lookups of objects: fewer than 40, where each match looked the concept up again.
- **`${properties:sep:key}` puts the separator before a first empty value (P3, on `main` too).** Not changed here: it predates this change and is issue #499.

ADR-0022 choice 10 records the read's work and the expansion from a value's start under **Chosen**, and under **Not chosen**: the expression as text for the labels after the read's work, a bound per label alone, a work per read that grows with the labels, and expanding every replacement before the build from its start only. It names the new limits: a value longer than that start whose matches render short shows less than Archi's, and which labels of a read get the error text depends on the order in which the read renders them.

Archi sources involved (no new port): `TextRenderer.renderWithExpression` and the renderers' `while (matcher.find()) text = text.replace(…)` in `com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`. Deviations from Archi added by this workset: a label rendered after its read has spent its work gives the error text, and a value longer than the bound is expanded from its start only.

## Validation

- `packages/core/test/label-expressions.test.ts` has five new tests:
  - the read's shared work: 100 labels of 108 kB of documentation with one budget render as many as the budget holds, the rest give the error text, and the work stays within one build step of `LABEL_READ_WORK`; after it, even `${name}` gives the error text;
  - the expansion from a value's start: the review's 12 MB documentation with a `$`, the same without one, and 350 values of 95 kB with a `$`, each showing its start at less than 3 million characters;
  - flags after `''`, `a`, `ab`, and `abc`, each cut between two flags;
  - the lookups of 1,000 distinct matches of one prefix;
  - a chain of 5,000 matches, each naming the next, that resolves in one pass.
- `apps/app-api/test/reader.test.ts` has a new test: a view of 100 labels of 108 kB of documentation, and a folder of the same 100 objects with `${documentation}`, each read showing both the cut text and the error text.
- Each mutation was run against the tests:

  | Mutation | Result |
  | --- | --- |
  | The budget not spent | the shared-work test fails |
  | A replacement expanded whole, not from its start | the expansion test fails |
  | Every replacement expanded before the build | the expansion test fails (the 350 values) |
  | A value inserted whole, not up to `BUILD_LENGTH` | the expansion test fails (the case without `$`) |
  | The window not moved off the second indicator of a flag | the flags test fails |
  | The cache of `targetOf` disabled | the lookups test fails |
  | No budget in the reader's view labels | the reader test fails |
  | No budget in the reader's folder labels | the reader test fails |

- `pnpm check` passed: 5,684 unit tests with 2 skipped, and 32 performance tests.
- No smoke run in this fix round; the smoke suite, with the read smoke that compares every label with the renderer of core, runs in the pull request's CI. HealthyData `main` at the time of this workset: `7befee5`.

## Known limitations and follow-up

- Issue #499: the separator of `${properties:sep:key}` before a first empty value.
- The backtracking of the patterns of `${if:…}` and `${nvl:…}` on a run of `\:`, named in the first review fixes, is unchanged.
