# Commit summary: the review fixes of the bound of a label expression (#484)

## Scope

The fixes for the first review of the pull request of issue #484. After the refutation, six findings held: two P1, two P2, and two P3. Both P1 findings said the same: the change bounded the length of a label, but not the work of rendering it. This workset bounds that work, makes it linear in the bounded text, and fixes the other four findings.

## Findings and what changed

- **A chain of distinct matches took tens of seconds (P1).** The review's example was an expression of 19 characters, `${propertiesvalues}`, over 6,000 properties whose values each name the next level of 9. That took 44 s for one label. `replaceMatches` copied the whole text, up to 100,000 characters, for each distinct match. The property renderer also searched all properties for each match. Now:
  - each renderer scans the text once and builds it once, from left to right (`buildReplaced`);
  - the replacement of each match is found once, with the later matches that it holds replaced in it. These are made from the last match to the first, so each is made once. That gives the result of Java's sequence of replacements, in which a replacement brings in a later match that the same pass then replaces;
  - each object's properties are read once per label, indexed by key (`propertyIndex`). Their joins for `${properties}`, `${propertiesvalues}`, and `${properties:…:…}` stop at the bound;
  - the object that a prefix refers to is found once per label (`targetOf`);
  - the work of a label is counted in characters scanned and built over all its passes. Beyond `LABEL_WORK` (32 million) the label gives the error text. A text at the bound through every pass stays well within that.

  The review's chain now takes about 0.1 s and about 10 million characters of work, and ends in the recursion error.
- **A value holding its own expression twice still took seconds (P1).** The value was documentation `${doc}${doc}` under the expression `${doc}`. A match that the text held again was replaced again over the whole text, and each time the matches doubled. The rendering above replaces each distinct match once per pass. The label is the recursion error in about a millisecond, with fewer than 200,000 characters of work.
- **A self-referencing text past the bound showed expressions as text (P2).** The examples were `${documentation} ` followed by 108 kB under `${documentation}`, and a name of `${name}` 20 times. The cut made the text a fixed point. Now a loop that ends on a pass that had to cut its text gives the recursion error. That pass made the text longer than the bound, so Archi's text changed and goes on growing there. As before, a text from which the cut takes an expression shows its start, where Archi gives the recursion error. Examples are the documentation of the first test with its expression at the end, and the review's case with the expression in the middle of 120 kB. The same holds for a cut that drops matches which would have resolved others in the same pass. That label may take more passes, up to the recursion error, where Archi makes a label of megabytes. Knowing what the dropped text would render costs the work that the bound saves. ADR-0022 choice 10 now records this deviation, with the alternative that was not chosen (every cut after the first pass as the recursion error, which turns a long but finite label into an error).
- **No test held the early stop or the cut's mark (P2).** Tests now count the characters built: `${name}` 1,000 times on 108 kB stays below 3 million, where building it whole made 108 million. A test also holds the mark of an expression that was cut and then renders short: `${property:zz}` 8,000 times gives `${property:z…`.
- **The cut split grapheme clusters (P3).** `startOf` now cuts between grapheme clusters with `Intl.Segmenter`, in a window of 64 code units before the cut. A letter keeps its combining marks and an emoji sequence stays whole. A cluster longer than the window is still cut between code points. The ADR names this.
- **The known limitations understated the cost (P3).** The first summary said the longest case took 0.26 s. Its limitation now says that this is not a bound, and names the review's 44 s and this fix. This corrects a statement in `commit-summary-484-label-documentation-bound.md` that the finding showed to be wrong. The work that the limitation named is done here.

Archi sources involved (no new port): `TextRenderer.renderWithExpression` and the renderers' `while (matcher.find()) text = text.replace(…)` in `com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`.

Deviations from Archi, with their reasons:

- A match that the text holds again is replaced once per pass. Archi replaces it again for each occurrence, which differs when a value brings in the match again: not only where that goes on to the recursion error, but also where an earlier replacement brings in a match of a finite chain, which Archi resolves in the same pass (corrected by the fifth review's fixes, `commit-summary-484-review-fixes-5.md`, which replace such a match again as Archi does).
- An occurrence that a replacement makes together with the text beside it, such as `n` + `am` + `e` inside `$model{…}`, is replaced in the next pass, not in the same one.
- A label beyond its work gives the error text.
- A pass that cut the text and came back to an earlier text gives the recursion error.

## Validation

- `packages/core/test/label-expressions.test.ts` has seven new tests, all failing on the code before this workset:
  - the review's chain of 6,000 × 9 (recursion error, 54,000 properties read, under 12 million characters of work);
  - a chain inside one pass that resolves as Archi's sequence does, and the chain of 200 × 9 with all its levels, giving Archi's label of 1,800 values;
  - the three doubling values of the review (recursion error, under 200,000 characters);
  - the two self-references past the bound (recursion error);
  - the early stop and the mark;
  - a label beyond its work (the error text, at the budget);
  - the cut between grapheme clusters, for `e` with a combining accent and a family emoji sequence.
- Each mutation was run against the 52 tests of the file:

  | Mutation | Result |
  | --- | --- |
  | Build without the early stop | 4 tests fail |
  | No cut flag | 1 test fails |
  | No recursion error for a pass that cut | 1 test fails |
  | No expansion of later matches inside a replacement | 2 tests fail |
  | The cut by code units, not grapheme clusters | 1 test fails |
  | No index of properties per label | the chain test does not end within 300 s |

- A differential comparison with the renderer of `main`, on 180 random expressions over random names, documentation, and properties, found no difference. For 4 of them the renderer of `main` did not end within 4 s, and this one gives an error label.
- `pnpm check` passed: 5,678 unit tests with 2 skipped, and 32 performance tests.
- The integration smoke on a fresh smoke stack with HealthyData `main` `7befee5` passed 169 of 169 steps. That includes the read smoke, which compares every label with the renderer of core. No GUI flow was run in this round: the whole GUI suite runs in the pull request's CI.

## Known limitations and follow-up

- The patterns of `${if:…}` and `${nvl:…}` still backtrack exponentially on a run of `\:` inside them. A run of 26 took about 2 s, on `main` too. This workset does not change those patterns. That is other work than this issue's. It is reported with the pull request, and becomes an issue when the owner decides on it.
- The conversion of documentation (#475) and `${wordwrap:…}` are not counted in the work of a label. Both are linear in their text: the documentation is converted once per read, and a wrap works over its own match.
