# Commit summary: the fourth review fixes of the bound of a label expression (#484)

## Scope

The fixes for the fourth review of the pull request of issue #484. After the refutation, five findings held: one P1, one P2, and three P3. The P1 and the P2 predate this change and are now issues of their own (#500, #501); this workset records them as known limitations and corrects the statements that they contradict. It fixes the three P3s.

## Findings and what changed

- **The patterns of `${if:…}` and `${nvl:…}` backtrack exponentially on a run of `\:` (P1, pre-existing).** A label of some 60 characters takes seconds at a counted work of about 1,000, so neither a label's bound nor the read's budget sees it. Not fixed here: it is issue #500. ADR-0022 choice 10 and the comment of `LABEL_READ_WORK` now say that the time that the budget bounds holds apart from #500.
- **The connection prefixes filter every relationship of the read per label without counting it (P2, pre-existing).** A large view with labels full of `source:`/`target:` prefixes takes seconds at 2% of the budget. Not fixed here: it is issue #501. ADR-0022 choice 10 said that "the count follows the time whatever the labels hold"; it now names the kinds whose count follows the time and the exceptions (#500, #501, `${wordwrap:…}`).
- **A property counted against a tree label's own bound (P3).** `PROPERTY_WORK` was charged against the label's bound, which follows its render length, for every property of an object that the label reads, whatever the label shows: a tree label of an object with more than some 10,240 properties gave the error text where a view renders the label. Now the properties count against the read's budget only (`spendRead` in `packages/core/src/label-expressions.ts`), so the count of an object's properties, which is the model's, cannot end one label; the read's budget still bounds them.
- **The read's time of one to two seconds did not hold for `${wordwrap:…}` (P3).** A read that spends the budget with `${wordwrap:1:${documentation}}` takes 2.7 s. The comment of `LABEL_READ_WORK`, ADR-0022 choice 10, and the third review fixes' summary now say one to three seconds, the most with `${wordwrap:…}`.
- **"10,000 labels that show a documentation of 2,000 characters three times" measured a label that shows it once (P3).** The measured expression was `${name} (${type})\n${property:Owner}\n${if:${documentation}:${documentation}}`. ADR-0022 choice 10 and the third review fixes' summary now describe that label, and add what showing it three times does: 10,000 such labels spend the whole budget and some 2,100 give the error text; in the model tree, at its bound of 4,096 characters, they take 865 million and all render.

The choices:

- **Property work (r4-3). Chosen:** count it against the read's budget only. A label reads an object's properties once whatever it shows, so their number says nothing of the label's own work, and the budget still bounds a read of many objects with many properties. **Not chosen:** scaling the label's own bound so that a property read fits it (a second constant that grows with no model limit, and an object can hold more properties than any bound chosen now); recording the tree's error text as a deviation (a label that renders in a view and not in the tree is a defect, not a choice).
- **Wordwrap's time (r4-4). Chosen:** correct the stated time to the measured worst kind, one to three seconds. It is the same order as the other kinds. **Not chosen:** weighting each character of `${wordwrap:…}` more (one more constant that the next measured kind would ask again, for a difference of a second).

## Validation

- `packages/core/test/label-expressions.test.ts`: a new test renders `${name} (${property:k0})` on an object with 10,340 properties at the tree's render length of 4,096 and at the full length, both `A (v0)`, and checks that the read's budget still counts the properties. It fails when `propertyIndex` charges the label's bound again (that mutation also fails the changed test below).
- Changed test: "gives the error text for a label beyond its work" bounds the counted work by the label's work plus the properties, which now count beside it.
- `pnpm exec vitest run test/label-expressions.test.ts` in `packages/core`: 61 tests passed.
- `pnpm check` passed: 5,688 unit tests with 2 skipped, and 32 performance tests.
- No smoke run in this round: the smoke suite runs in the pull request's CI. The reader of the app-api did not change. The last smoke run of this pull request used HealthyData `main` `7befee5`.

## Known limitations and follow-up

- #500: the patterns of `${if:…}` and `${nvl:…}` backtrack exponentially on a run of `\:`.
- #501: the connection prefixes filter every relationship of the read for each label without counting the work.
- #499 stays as the second review fixes' summary says.
