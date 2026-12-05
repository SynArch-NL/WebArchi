# Commit summary: the external review of the timeline timings (#214)

## Scope

This commit fixes the two findings of the external review of 1be2777 on pull request #240.

## The findings

1. **P2: the edit's timings began after the release.** The guard took its time only after `applyEdit` had gone through both scenes and built the operations. The engine's own work at the release came before that: the last moves, a nesting's drawing, and the feedback. It held. **Fixed:**
   - the engine reports a pointer's gesture with the time stamp of its release, as a third argument of `onChange` (`packages/diagram/src/dom.ts`), for a drag, a resize, and a bend;
   - the view's edits start the guard's time there (`Guard.startedAt`), never later than now;
   - moves by the keys give no time stamp, and start when the engine reports them.
2. **P2: a read's arrival and the answer were compared in wall-clock milliseconds,** which can be equal for an older read that arrived in the same millisecond as the answer. It held. **Fixed:** the view keeps when each read began in the order of events that reads and answers share (`viewReadStartOf`, `nextEventSequence`), and the answer's place in it (`lastAnswerAt` of the editing context). Only a read that began after the answer counts as showing the edit, the same order that `ViewReads` uses to drop an older read.

## Measurement

`pnpm measure:drag`, S5 again, medians of the runs after the first:

| Timing | Median | Over the runs | The measurement's own time beside it |
| --- | --- | --- | --- |
| The engine's update of the read | 0.3 ms | 0.3 to 0.5 ms | — |
| The edit's answer | 145 ms | 136 to 159 ms | the write, 140 ms |
| The edit shown | 586 ms | 571 to 611 ms | the view shown after the release, 604 ms |

The plan's section 4.5 gives these numbers.

## Tests

`packages/diagram/test/frames.test.ts`: a drag is reported with the time stamp of its release. The order of a read and an answer is not tested by itself: the view compares the two numbers it is given, as `ViewReads` does.

## Validation

- `pnpm check` passed: 3205 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: S5 as above, and `pnpm test:gui --trace off diagram-editing`: 10 passed in parallel, and 1 alone.
