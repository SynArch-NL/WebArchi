# Commit summary: the second review fixes of the cost of an operation (#359)

Refs #359.

## Scope

The second review of pull request #422, at `777e9c3`, of the commits since the first: reviewer agents per angle, then an agent that tried to refute every finding. Two findings hold after the refutation (one P2, one P3); no candidate was refuted. This commit fixes both.

## Findings and what changed

- **correctness-1 (P2), an inverse with an invalid stored value past the eleventh item of a list was answered as too large.** `fitsOperationWhenListsCut` cut every list of a refused inverse to the smallest `maxItems` anywhere in the contract, which is 11 (the relationship types of a `setArmSettings`), not 1,000. A `setBounds` of twelve objects whose twelfth had a stored width of -5 (the contract takes -1 at least) was answered `413 RequestTooLarge`, "a list of it holds more items than the operations contract takes", while no list was too long; the same edit of three of the objects was `500 StoredModelInvalid`. The cut is replaced by `refusedOnlyForListLength` in `apps/app-api/src/models/operations-contract.ts`: `assertInverse` answers `413` only when every error of the inverse is a `maxItems` error, that is a list longer than its own limit, and `500 StoredModelInvalid` for any other error, wherever in a list it is and also beside a list that is too long. The errors are those of the operation that the inverse's `type` names, and of each operation of a compound one by one (a compound's own list checked by a compound without its operations), since the union of all operations reports the errors of every member, most of them for the members that the value is not. No union inside an operation holds a list with a `maxItems`, so every `maxItems` error is the value's own list; a test pins that. The compound's limits are one constant (`COMPOUND_OPERATIONS`), used by the contract and by that check; the OpenAPI document is unchanged.
- **docs-rules-1 (P3), the first review summary said the lists were cut to 1,000.** Its line on docs-rules-4 now says 11, with a note that this round corrected it and replaced the cut, and its known limitation names any list longer than 11 items, fixed here. ADR-0014 (the inverse in "No edit is stored without an inverse", the row of 413 in the table of answers, and "An edit whose inverse would hold more") now says that an inverse is too large for a list only when that is all that the contract refuses in it, and that any other refused value stays `500`.

Tests (`apps/app-api/test/request-limits.test.ts`, "an edit whose inverse the contract refuses"):

- a `setBounds` of twelve objects of a view of Archisurance, the twelfth with a stored width of -5, answers `500 StoredModelInvalid` as a dry run and as an edit and writes nothing; on `777e9c3` it answered `413`;
- the `setBendpoints` of a connection with 1,001 bendpoints answers `413` as a dry run and as an edit, now also inside a compound, and writes nothing;
- `refusedOnlyForListLength` directly: true for 1,001 bendpoints, alone or in a compound, and for a compound of 1,001 operations; false for an invalid width on the 12th or the 1,200th item, for 1,001 bendpoints of which one is not an integer, for a compound with a list too long beside an invalid value, for a value the contract takes, an unknown type, a compound in a compound, and no object;
- no list with a `maxItems` is inside a union of any of the 49 operations (the walk finds the lists inside the union of all operations, as a control).

Mutations: the code of `777e9c3` (the cut, with the new name exported for the test) fails the twelve-object route test (`413`) and the direct test; `every` replaced by `some` in `refusedOnlyForListLength` fails the direct test.

## Validation

- Targeted: `request-limits.test.ts`, `inverse-minimums.test.ts`, `failure-answers.test.ts`, `connection-operations.test.ts`, `profile-operations.test.ts`, `operation-work.test.ts`: 157 tests; `pnpm generate:check` current.
- `pnpm check`: clean (359 unit test files, 5,211 tests and 2 skipped; the 7 performance files, 24 tests).
- Smoke stack with HealthyData at `f6071c6` (`origin/main`): `pnpm smoke:integration` 163 of 163 steps; GUI `editing.spec.ts` (the edits of the model tree and the Properties view, each undone, which the operations route serves): passed (17 and 1 tests).
- Not run: the rest of the GUI suite, which CI runs.

## Known limitations

- [#425](https://github.com/SynArch-NL/WebArchi/issues/425), [#426](https://github.com/SynArch-NL/WebArchi/issues/426), and [#427](https://github.com/SynArch-NL/WebArchi/issues/427), as in the first review summary.
- An inverse with a list too long and also another refused value is answered `500 StoredModelInvalid`, not `413`: an edit of fewer objects would still fail on that value.
