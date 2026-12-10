# Commit summary: the second review fixes of the timing tests (#460)

## Scope

The fix of the agent's second own review of the pull request for #460, which reviewed the commit of the first review fixes ("Claude review", second round). It raised two candidate findings, both P3. One held after the attempt to refute it; the other was refuted. Only a test changes.

## Findings and what changed

- **The processor-time guard on the thread of the requests was bounded by the reading's budget, far above the work it bounds** (`apps/app-api/test/upload-reading.test.ts`, the reading off the thread of the requests). Before, the bound was the budget of the reading (1,000 ms), while the work measures 10 to 40 ms. A hold of 700 ms before the file reached the reading process passed both this bound and the order of the answers. The bound is now its own constant, `HELD_PROCESSOR_MS` = 300 ms: about ten times the measured work, and well below a hold that the order of the answers lets through.

## Not fixed

- **Processor time grows on a slower processor, and the bound of the archive of 10,000 entries leaves a margin of four to five times** (`packages/archimate-io/test/archive-work.test.ts`). Refuted, so not fixed:
  - Load from other processes, the cause in the issue, barely moves this measure (307 ms unloaded, 361 ms beside twice as many spinning processes as processors).
  - A processor five times slower than the one the suite runs on is hypothetical.
  - A wider bound would let through the regression that the bound guards (2.6 s).

## Validation

- `apps/app-api/test/upload-reading.test.ts`: 6 of 6 passed, three times. It also passed twice next to one spinning process per processor.
- A temporary busy wait of 700 ms at the start of `readModelFile` (`apps/app-api/src/models/file-reading.ts`) fails the test: 729 ms against a bound of 300 ms. The wait was reverted.
- The full `pnpm check` was not run again for this one-constant change of a test. The CI of the pull request runs it, together with the smoke suite. No HealthyData commit applies, because only a test changed.

## Known limitations

None beyond those of the earlier summaries.
