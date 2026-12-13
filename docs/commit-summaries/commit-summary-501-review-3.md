# Commit summary: the own review of the second review fixes of the connection prefixes (#501)

## Scope

The own review of the fix commit `f0cad01` of pull request #509. That commit raises the read's label budget `LABEL_READ_WORK` from 1,000,000,000 to 1,500,000,000, and updates ADR-0022 choice 10 and the tests that depend on it. The coordinator read the diff. This summary records the review; it changes no code.

## Review and outcome

No finding.

- **The time cost:** the raise trades time on the request thread for a margin for legitimate reads. A spent budget takes 1.5 to 2.6 s on a loaded machine, and up to about 5 s under a heavy load. Before this pull request it took 4 to 8 s at the old budget. ADR-0022 records the trade, with 1e9 and 2e9 as not chosen.
- **The tests:** the fractions of the budget in the core tests were tightened, so they still guard: a mutation back to 1e9 fails. The reader test grew from 600 to 800 labels so that the view still spends the budget. Its 20 s timeout matches the other long tests in that file; the test counts work, not time.

## Validation

- The fix agent's full check at `f0cad01` passed: 5,741 unit tests and 2 skipped, and the scripts' 32 tests.
- HealthyData: no stack ran in this review. The first workset's smoke run used `b023406`.

## Known limitations

None new.
