# Commit summary: the unit tests run happy-dom 21 and jsdom 31

Closes #139.

## Scope

The unit tests of the web and the diagram ran in `happy-dom` 20.14.6, which has two high advisories fixed only in 21: host code execution through an unsanitised import alias ([GHSA-834v-8h66-3h79](https://github.com/advisories/GHSA-834v-8h66-3h79)) and server-side request forgery through iframes and stylesheets ([GHSA-c8p4-j97h-3vg8](https://github.com/advisories/GHSA-c8p4-j97h-3vg8)). `jsdom` was a major behind as well. Both are test-only dependencies.

## Changes

- `apps/web/package.json`: `happy-dom` `^21.0.4` and `jsdom` `^31.0.1`; `packages/diagram/package.json`: `happy-dom` `^21.0.4`.
- `pnpm-lock.yaml`: vitest also resolves both as its optional peers in the packages that do not depend on them. Those resolutions held 20.14.6 and 30.1.2, so `pnpm update -r happy-dom jsdom` moved them too. The lockfile now has one version of each. Nothing outside the two packages' own dependencies changed: jsdom 31 drops its CSS libraries for an integrated implementation and adds `parse5` 8 and `bcp-47`.
- No code or test changes:
  - happy-dom 21 no longer loads CSS files and iframe pages by default, which is the fix of the second advisory. The tests load nothing from outside.
  - jsdom 31 changes its canvas backend and its CSS parsing. Only `apps/web/test/markdown.test.ts` and `markdown.performance.ts` run in jsdom (DOMPurify), without canvas. jsdom 31 needs Node 24.15 or later; the repository runs 24.22.

## Archi

Nothing ported.

## Validation

- `pnpm test` before and after: 251 files and 2925 tests passed, with 1 skipped in both runs. That skip is `scripts/lib/healthydata-database.test.mjs`, which is skipped when its shell is missing and is unrelated to this update.
- `pnpm check`, the performance tests among them.
- `pnpm audit`: no known vulnerabilities.
- No smoke run in this commit: both packages are dev dependencies of the unit tests only, not in the GUI tests (Playwright's Chromium) and not in any final image. The build stage of the web image does install them (`apps/web/Dockerfile`, `pnpm install --frozen-lockfile` with dev dependencies), so that image was built and smoke tested in the review fixes (`commit-summary-happy-dom-21-review-fixes.md`).

## Known limitations and follow-up

None.
