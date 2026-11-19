# Commit summary: the review fixes of undici staying on 7

Refs #143. The own review of pull request #153, in the lighter form for a documentation change with a decision (the claims checked against the code and sources, each finding then checked by an attempt to refute it), left two low findings. Both are fixed here.

## Fixed

- **The refusal test was described wrongly.** `commit-summary-undici-stays-on-7.md` said the test calls a server whose certificate comes from another CA. In the test, the server keeps the test CA's certificate and the client is given another CA's root. The sentence now says so; the earlier summary is changed because it was factually incorrect.
- **The decision row did not link the earlier record.** `docs/healthydata-authentication-plan.md`, W5 (the callers), already records that undici 8 refuses Node 24's `fetch` handlers. The row in `docs/adr/README.md` now links it, so #91 finds both records.

## Archi

Nothing ported.

## Validation

Documentation only: `pnpm format:check` and `git diff --check`; the new link's anchor checked against the heading of W5.

## The external review

The external review of `b7b6571` found one point (P3), fixed in the commit after it: `commit-summary-undici-stays-on-7.md` said that Node 24.22 bundles undici 7.30.1, but 24.22 is a release line: 24.22.2, on which the trial ran, bundles 7.30.1, and 24.22.3 bundles 7.30.2. The sentence now names the major and the exact Node release of the trial.
