# Commit summary: the review fixes of happy-dom 21

Refs #139. The own review of pull request #158 at its first commit covered correctness, regressions, security, tests, and documentation, and each finding was then checked by an attempt to refute it. Two low findings survived; both are fixed here.

## Fixed

- **The web image installs the updated packages.** `commit-summary-happy-dom-21.md` says the two packages are in no image. The build stage of `apps/web/Dockerfile` runs `pnpm install --frozen-lockfile --filter @webarchi/web...` with dev dependencies, so happy-dom 21 and jsdom 31 are installed there; the final nginx image holds neither. A smoke session built the stack from this branch: the web's install ran against the new lockfile (not cached), and the smoke suite passed.
- **The repository's Node floor was below jsdom 31's.** `engines` in `package.json` allowed Node 24.5 and later, and jsdom 31 needs 24.15 or later on the 24 line. The floor is now `>=24.15`, and `README.md` and `docs/testing.md` say so. The test scripts' message about `tls.setDefaultCACertificates`, which Node 24.5 introduced, stays as it is: it names that function's own floor. `.nvmrc` (24.22) and the images (`node:24-bookworm-slim`) are above the new floor.

## Archi

Nothing ported.

## Validation

- In one session on a fresh smoke stack with HealthyData `main` at `b9b68fa`: `pnpm stack:test:up`, which built the web image with the new lockfile, and `pnpm smoke:integration`, 151 of 151 steps.
- `pnpm check`.

## The external review

The external review of `19e7606` raised three points.

- **P1, "keep review fixes in a separate commit": refuted.** The dependency update is `be350c8` and the review fixes with this summary are `19e7606`, a separate commit. The review read the head commit as if it held both.
- **P3, the claim "in no image": fixed.** `commit-summary-happy-dom-21.md` is changed, as it was factually incorrect. It now separates the web image's build stage, which installs the packages, from the final images, which hold neither.
- **P3, a second Node 24.5 requirement: fixed.** `docs/testing.md`, the section on how the smoke suite reaches HealthyData, still said that WebArchi requires Node 24.5. It now says 24.15 and keeps 24.5 as the floor of `tls.setDefaultCACertificates`. The test scripts' own error message still names Node 24.5, as the floor of that function.
