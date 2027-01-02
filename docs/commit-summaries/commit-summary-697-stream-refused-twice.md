# Commit summary: a fake event stream is refused once, so that no test takes the stream of another (#697)

Closes #697.

## Scope

"takes the rows of a folder away that is gone, and selects the folder in their place" in `apps/web/test/answeredAgain.test.tsx` failed now and then: the rows never went. The fault is in the tests alone. The tree never heard of the change.

## The cause

1. An earlier test of the file, "is read once at each refusal of the event stream", refused the same stream twice. At each refusal the app waits before it opens the next stream (`followModel` in `apps/web/src/api/modelEvents.ts`), and it keeps one timer. The second refusal put its timer in the place of the first.
2. At the end of that test the app stopped the second timer. The first went on.
3. That timer ran out 5 s after the first refusal, during a later test, and opened a stream for a workbench that was closed already.
4. The tests speak to the stream that was opened last, which was that one now. Nobody listened to it, so a change or a refusal told there reached no workbench.

Which test failed depends on where those 5 s ended. In the failed run of CI they ended in the test named above, and its log has no read of the folder that was answered 404, where a run that passes has three. "shows what changed meanwhile also when an own edit is answered before the model" (#596) failed by the same cause in a run for this issue. It is likely that the two failures of issue #646 had this cause too: that issue held them for a tree that drew its answer late.

A user cannot meet it: a browser tells an `EventSource` once that it is closed for good, and nothing after that. So the app sets one timer for each stream, and its end clears it. `apps/web/test/liveUpdates.test.tsx` holds that no stream opens after the end.

## Changes

- `apps/web/test/fakeEventSource.ts`: a stream that was refused cannot be refused again. A test that tries fails at once, with what to do.
- `apps/web/test/answeredAgain.test.tsx`: the test that refuses twice refuses the next stream the second time, which the app opens by itself after its wait.

No code of the application changed.

## Comparable places

- No other test refuses one stream twice: every test that refuses a stream passes with the new rule.
- The folders of the touch shell's Browse: their tests refuse no stream. They read through the components' own queries, and what the tree and Browse read had no part in the fault.

## Archi

Nothing ported.

## Validation

- **The cause brought each time:** the earlier test, and after it each of the two tests above, made to wait until the forgotten timer has opened its stream. Both fail with the messages seen before. With the fix, no stream opens in that time, and both pass.
- **Without the change of the earlier test,** it fails at once by the new rule of the fake stream.
- **Repeated on a loaded machine:** `answeredAgain.test.tsx` passed 7 times of 7, in rounds of three and four side by side.
- `pnpm check`: 10,028 tests passed (4 skipped), and the 32 of the performance suite.
- Not run: the smoke suite and the GUI flows, which this does not touch; the pull request's CI runs them. No stack was used, so no Trilibre commit is named.

## Known limitations

Some tests still tell a stream something after its refusal, as if it were the next one. That sets no timer, so it reaches no other test.
