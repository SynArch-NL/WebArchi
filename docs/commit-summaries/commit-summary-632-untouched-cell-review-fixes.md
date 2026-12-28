# Commit summary: the review fixes of an untouched cell of several values (#632)

The own review of [the change](commit-summary-632-untouched-cell.md) had two findings (P3), none refuted, both fixed here. It found no fault in the code, which does not change.

## Findings

1. **The summary named a class of Archi that does not exist.** It is `ValueEditingSupport` of `UserPropertiesSection`. Corrected in the summary.
2. **No test went on to a next cell with Tab,** although the summary said so: the two objects of the test share one property, so its value cell is the last one. A test of its own now walks by Tab through the names and the values of two properties whose values differ, and nothing is stored.

## Validation

- `apps/web/test/propertiesTab.test.tsx`: 23 tests pass; on the code of `main` five of them fail, the new one among them. The types, the lint rules, and `pnpm docs:check` pass. The full check ran on the change itself, and runs again in the pull request's CI.

## Archi

Nothing ported.

## Known limitations and follow-up

None.
