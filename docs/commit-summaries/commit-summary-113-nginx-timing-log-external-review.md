# Commit summary: the external review of the web's log (#113)

## Scope

This commit fixes the one finding of the external review of 6e2b026 on pull request #253.

## The finding

**P2: the baseline report still stated the limitations that #113 removes.** The review fixes had pointed the report's first paragraph on the logs to the new section. The same paragraph, and two of its known limitations, still said that the counts of HealthyData calls were in no log and that nginx's log held no time. It held.

**Fixed:** `docs/measurements/performance-preview-baseline.md` says these held when the baseline was taken. The first limitation adds that nginx now logs `Server-Timing` with every request's time, so a baseline taken now has the counts of every request. The report's numbers do not change.

## Validation

- `prettier --check` of the report. A change of wording in a measurement report; no test applies.
