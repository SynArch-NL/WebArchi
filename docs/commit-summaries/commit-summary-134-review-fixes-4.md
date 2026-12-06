# Commit summary: the review fixes of images up to 8 MiB, after HealthyData #89 (#134)

## Scope

The own review of pull request #135 (issue #134) of everything since its November review (the merges of `main` `22ca383` and `cbb09f4`, the workaround and its removal, the documents), "Claude review", round 4, from every angle, then the coordinator's refutation. Two findings (P3) hold and are fixed here; nothing is refuted. The review found the merges complete (nothing of `main` lost or doubled), the workaround's net effect on code nil, the measurement script confined to the smoke stack and cleaning up after itself, and every acceptance criterion of #134 met.

## Fixes

- **The smoke suite's floor of passed steps did not follow the suite.** The suite grew from 163 to 165 steps with the two 8 MiB steps, while `MINIMUM_PASSED_STEPS` stayed 150, whose comment says to raise it when the suite grows; the two new steps could later be left out with the run green. The floor is 152, which keeps the margin of 13 steps that #320 chose for pull requests that run beside each other.
- **ADR-0007 said that `packages/model-rdf` refuses another datatype than `xsd:string` when it reads text.** It does not: `storedObject` gives a stored value the datatype of its predicate and does not check the one it was stored with, as for the image bytes. The sentence now says so, and that the writers of model triples (the app-api and the installer, by their write scope) keep text `xsd:string`. The two summaries that named it as follow-up (`commit-summary-134-review-fixes-3.md`, `commit-summary-134-on-healthydata-main.md`) stay as records; this fix settles it, so no issue is needed.

## Not fixed

Nothing.

## Validation

- `tests/integration/smoke-suite.mjs`: ESLint, the formatter, and the scripts' type check; the last smoke run passed 165 steps, above the new floor (HealthyData `main` `7befee5`).
- The formatter and `pnpm docs:check` on the changed documents.

## Known limitations and follow-up

As in `commit-summary-134-on-healthydata-main.md`: the 8 MiB `addImage` stays above the mutation budget, the owner's open decision #84.
