# Commit summary: the third round of review fixes of the limits on signing in (#296)

Refs #296, pull request #581. It builds on `docs/commit-summaries/commit-summary-296-nginx-clients.md`.

## Scope

The findings of the agent's third review of pull request #581, of everything after the first round of fixes: the second round, the merge of `main`, and the client that nginx counts. Four findings (one P2, three P3), all fixed: one with a test, three in texts. No code of the product changes.

## Findings and what changed

- **A success forgets both windows of its pair** (P2). A unit test makes three typos and a success in every minute for ten minutes, thirty failures of which the pair may have twenty in fifteen minutes, and expects no refusal (`apps/app-api/test/rate-limit.test.ts`). A success that forgets the minute alone fails it.
- **Where every client shares one address they share the rate of nginx too** (P3), which covers single sign-on. ADR-0017 says so there and in what a stranger can do from the user's own client address.
- **The numbers of the starts and the returns of single sign-on** (P3), a hundred of each per client in fifteen minutes, stand in ADR-0017, to which `infra/docker/README.md` and `docs/development-agreements.md` refer. The README says that they count per client alone.
- **What the rate of nginx does not count** (P3), the read of the session and the sign-outs, stands beside it in ADR-0017 and in the README.

Two earlier summaries of this pull request (`commit-summary-296-review-fixes-2.md`, `commit-summary-296-nginx-clients.md`) are corrected where they had become out of date.

## Validation

- `pnpm check` passes: 6,522 tests, 2 skipped, and the 32 performance tests.
- Not run: the smoke suite again, which runs in the pull request's CI. The run on a fresh smoke stack with Trilibre `0c7ab0c` is in `commit-summary-296-nginx-clients.md`; since then only a test and documents have changed.

## Known limitations and follow-up

- What a flood, and five or more clients together, can still do is in ADR-0017.
