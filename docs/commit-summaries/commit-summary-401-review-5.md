# Commit summary: the review of the fourth round's fixes of the kept variant, without findings (#401)

## Scope

The own review of the fourth round's fixes of pull request #421 (issue #401), commit `ff7edb8`, "Claude review", round 5: the coordinator read the change against the fourth review's two findings and the reviewer's tested fix. No finding; this workset changes nothing but records the review.

## What was reviewed

- `settlePending` with `when: 'removal'`: a removal without volumes that finds the installer not started writes the note again with `installer: null` instead of forgetting it, so a later installer started with the noted variant counts as started and the note can no longer settle as unknown; `destroy` and `reset` (`withVolumes`) forget it as before, since they remove the data an installed demo model would have held.
- The messages and `docs/testing.md` ("Install variants") match that behaviour; the two windows that remain (one `down` that inspects before the installer starts and removes it after; a `destroy` during an update that is then interrupted) are recorded as known limitations in `commit-summary-401-review-fixes-4.md`.
- The fourth round's validation stands: the targeted tests (126) fail at `26262b7` where they should (8), and the full check passed.

## Validation

- Text only: no tests, smoke run, or HealthyData commit; no preview, demo, or production command was run.

## Known limitations and follow-up

As in `commit-summary-401-review-fixes-4.md`.
