# Commit summary: the plan's section 2 no longer describes the development machine (#108)

## Scope

Issue #108, a correction found by the review of pull request #104. `docs/performance-plan.md`, section 2, described the machine of its measurements by its role and its number of cores. The shared agreements of `AGENTS.md` keep the development environment out of project documents, and they did so already when the plan was merged.

## Changes

- `docs/performance-plan.md`, section 2: the machine is "one machine for all these measurements, not the preview's host", and the machine of the earlier reports is named as such. `docs/measurements/performance-drag.md` points to that section already ("the one of the analysis").

## Validation

- `prettier --check` of the plan. A change of wording only; no test applies.
