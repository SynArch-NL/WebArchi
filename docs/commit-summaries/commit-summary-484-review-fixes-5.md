# Commit summary: the fifth review fixes of the bound of a label expression (#484)

## Scope

The fix for the external review of the pull request of issue #484 at `87cc987`. It left one finding (P2), which was checked first by rendering its case on `main` and on the head of the pull request. It holds, and this workset fixes it.

## Finding and what changed

- **A repeated match lost its effect on a finite chain of replacements (P2).** Properties `p0` to `p7` each hold `${property:p<n+1>}`, and `p8` holds `end`. The expression names each from `p8` down to `p0` and back up to `p8`. `main` renders eighteen `end`, as Archi does: its sequence of replacements replaces `p0`'s second occurrence, and then `p1` to `p8` again, each over the text that the replacements before it brought in. The head of the pull request gave the recursion error. Its `replaceMatches` replaced each match once per pass, at its first occurrence, so each pass resolved one level of the chain, and the chain is longer than the passes allowed.

  Now `replaceMatches` in `packages/core/src/label-expressions.ts` keeps Java's steps. Each occurrence of a match that has a replacement is one step, in the order of the text. The value of a match is still found once, as it depends on the match alone. The expansion of a step is its value, with each match in it replaced by the expansion of that match's first later step. A match without a later step stays. An occurrence in the text uses the expansion of its match's first step. So an occurrence that an earlier step brings in is replaced at its next step, with the steps after that one, as Java's `text.replace` at that step does. The expansions are still made when a build first reaches them, once each, on the stack of `Expansions`, from the start of a value only and as far as the build length. They are kept by step instead of by match. A step's later step is found by a binary search in the steps of its match.

  The value that holds its own expression twice (documentation `${doc}${doc}` under `${doc}`) now follows Java's sequence too. Its steps double in each pass, and in the fourth pass each of its 2,048 steps expands to the build length. The label therefore ends at its bound on work (`LABEL_WORK`, 32 million characters) with the error text, in a few milliseconds. Before this fix it gave the recursion error at some 100,000 characters. A name of `${name}` twenty times ends the same way. Archi's text goes on growing in both cases. The first review's concern, the seconds that the doubling took, stays solved: the work is bounded by the label's count.

- **A statement in the first review fixes' summary was wrong.** It said that Archi's second replacement of a repeated match differs only where it goes on to the recursion error. This finding shows that it also differs in a finite chain. `commit-summary-484-review-fixes.md` now says so and points here.

The choice:

- **How a repeated match is replaced. Chosen:** expand each step of Java's sequence, with the later steps that it brings in, kept by step and made only when a build reaches it. It gives Java's result, and the work stays bounded: each step is expanded at most once, as far as the build length, and is counted against the label's work and the read's budget. **Not chosen:** replacing each match once per pass, at its first occurrence. It was cheaper for the doubling value, but it gives the recursion error for a finite chain that Archi resolves in one pass. Java's own `split` and `join` per occurrence, as `main` does, costs a copy of the text per match, which the first review bounded. An expansion that starts with an expansion beyond the bound could reuse that expansion without a copy. That was tried, and dropped: the doubling value still took 8 million characters and its label would differ only in which error text it shows, while two tests of a label beyond its work would then render.

ADR-0022 choice 10 now says that each step of Java's sequence is expanded, and that the doubling value ends at the label's bound on work with the error text.

## Validation

- `packages/core/test/label-expressions.test.ts`: a new test renders the review's chain and expects eighteen `end`. It fails on `87cc987` with the recursion error.
- Changed tests: the doubling value (`${doc}${doc}`, `${doc}${doc}$model{`, `${doc}${doc}${name}`) now gives the error text, with work above `LABEL_WORK` and below `LABEL_WORK` plus twice the render length. Before, it gave the recursion error with work below three times the render length. A name of `${name}` twenty times also gives the error text within that bound, where it gave the recursion error; the documentation that holds its expression before 108 kB still gives the recursion error. Both changed tests fail on `87cc987`. Their expectations follow from Java's sequence, which `main` does not finish within seconds for them.
- `pnpm exec vitest run test/label-expressions.test.ts` in `packages/core`: 62 tests passed.
- A differential fuzz against `main`'s renderers, extended with properties that name one another in chains, with repeated matches of those chains in the expression and values that hold a match twice: 20,000 cases of the extended fuzz and 10,000 of the earlier one, with no case where the two render a different text. Of the 3,164 cases where this branch gives an error text, `main` gives the same error text in 2,920; in 4 it gives the error text where this branch gives the recursion error, as its text grows beyond a string's length; and in 240 it does not finish within 3 s. No case renders a text on `main` where this branch gives an error text.
- The measurements of the read's budget give the same counts as at `87cc987`: 10,000 labels of a name and a documentation of 2,000 characters spend 427 million characters (0.37 s); 10,000 labels that show that documentation three times spend the budget, and 2,112 give the error text (0.58 s); at the model tree's render length of 4,096 they spend 866 million and all render. A read of 200 labels of the doubling value spends the budget in 37 ms, and all 200 give the error text.
- `pnpm check` passed: 5,689 unit tests with 2 skipped, and 32 performance tests. A first run failed one test of `scripts/lib/web-error-log.test.mjs`, which reads the order of an awk pipe's output under load; it passed three times alone and in the second full run, and this change does not touch it.
- No smoke run in this round: the smoke suite runs in the pull request's CI. The reader of the app-api did not change. The last smoke run of this pull request used HealthyData `main` `7befee5`, which is still the current `main`.

## Known limitations and follow-up

- An occurrence that a replacement makes together with the text beside it is still replaced in the next pass, not in the same one, as the first review fixes' summary says.
- A value that holds its own expression more than once now spends the label's whole work before it gives the error text. The read's budget bounds the labels of a read together, so some 30 such labels spend a read's budget.
- #499, #500, and #501 stay as the earlier summaries say.
