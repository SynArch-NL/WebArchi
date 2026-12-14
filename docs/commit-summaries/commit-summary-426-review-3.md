# Commit summary: the own review of the second review fixes of the places of a move (#426)

## Scope

This summary records the own review of commits `95fa69a` and `328a734` of pull request #518. It changes no code.

## Review and outcome

No finding.

- **`ListPlaces`'s new optional `newHeap`:** the argument defaults to a plain array, and no caller outside the test passes it. So nothing changes at run time. The test uses it to give `ListPlaces` an array that counts every step over the heap.
- **The test of the heap's cost:** with a mutation that sorts the heap at every claim, the growth from 250 to 1,000 places is 15.2 times, and the test fails. On the head it is 4.8 times, under the limit of 6. It is deterministic: it counts steps, not time.
- **The class comment, the test file's header, and `docs/testing.md`:** they now describe the heap and its cost of about n log n.
- **`328a734`:** it removes a lock file that a local check had left in the tree and that `95fa69a` had committed.

## Validation

- `pnpm check` at `328a734`: 5,786 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No stack ran in this round. The earlier round's smoke run used HealthyData `7befee5`.

## Known limitations

None new.
