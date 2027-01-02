# Commit summary: the review fix of the fake event stream that is refused once (#697)

## Scope

The review of this issue's change (correctness, security, tests, and documentation, by one reviewer) left one finding, in the commit summary. The reviewer brought the cause about again, with the old tests and the new ones, and found no other test that leaves a timer or a stream behind.

## Changes

- `commit-summary-697-stream-refused-twice.md` named the wrong test for the rule that no stream opens after the end. It is `apps/web/test/liveUpdates.test.tsx`, which fails when the end does not clear the timer.

## Archi

Nothing ported.

## Validation

- `pnpm docs:check` and the formatting pass. Nothing but documents changed since the full `pnpm check`.

## Known limitations

None beyond those of the first summary.
