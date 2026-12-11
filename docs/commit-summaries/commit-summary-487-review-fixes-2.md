# Commit summary: the second own review of the undo kept when busy (#487)

## Scope

The own review of the fix commit `d7dac28` of pull request #491, which changed behaviour. One reviewer covered every angle and then tried to refute each candidate. One finding held, a P3, fixed here.

## The finding and its fix

- **P3, the mark of a retried command survived a refusal that keeps it.** `CommandStack.step` put a command back unchanged after a `keep` refusal (a busy process, `WritesDisabled`). A `retried` mark from an earlier timeout therefore stayed. The sequence timeout, busy, timeout dropped the command, although ADR-0014 says a timeout drops it only at two tries in a row. After `WritesDisabled`, whose notice says the step stays until the storage takes changes again, the first timeout afterwards dropped it at once.
  - `packages/editing/src/command-stack.ts`: a kept command is now marked as retried only when the refusal was a `once` refusal. A `keep` refusal clears the mark, so only two timeouts in a row drop the command, as the documents say.
  - `packages/editing/test/command-stack.test.ts`: a new test answers an undo with a timeout, then busy, then a timeout. The command is still kept, and the fourth try undoes. With the old line back, the test fails (1 failed, 11 passed).

Not refuted, and no finding: the undo offer of the touch shell; a step that succeeds goes to the other stack without the mark; `refusalPasses` has no user left; the texts go through the catalogue.

## Validation

- `packages/editing/test/command-stack.test.ts`: 12 passed.
- The mutation above was run.
- `pnpm check` passed: 5,653 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run: the change is inside the command stack and is covered by its unit tests. CI runs the suite. The branch's smoke run used HealthyData `7befee5`.

## Known limitations

None new.
