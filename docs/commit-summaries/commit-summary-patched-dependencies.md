# Commit summary: dependencies on patched versions

Closes #138.

## Scope

The patch and minor updates that remove the advisories `pnpm audit` reported on 2026-11-14 for the dependencies that run in production and for the development tools, and regression tests for the two denial-of-service paths of the app-api the issue names. The major updates of `happy-dom` and `jsdom` (#139) and the other major updates (#140 to #143, #91) are not part of it.

## Main changes

- **Direct dependencies**, each range raised to the version installed:
  - `apps/app-api`: `markdown-it` 15.0.2 → 15.0.3 (GHSA-gfr2-rv44-r23c, high, and GHSA-vfgh-jcmw-g37q), `re2js` 2.8.6 → 2.10.0 (GHSA-gg6h-894w-4m9c, high; 2.10.0 also refuses `\p{…}` names that are no Unicode class, such as `\p{constructor}`, which earlier versions took), `fastify` 5.12.5 → 5.12.8 (GHSA-389g-gv7q-r4x8, and the security release 5.12.8; the range was `^5.0.0`).
  - `apps/web`: `markdown-it` 15.0.2 → 15.0.3, `dompurify` 3.4.16 → 3.4.18 (GHSA-cg2g-xh64-v4q7, critical, GHSA-mrv2-3pqr-j5jr, GHSA-c6gr-qvv4-5v3f), `vite` 8.3.2 → 8.3.8 (six advisories of its development server; the range was `^8.0.0`). Vitest's own `vite` moves with it.
  - The root: `eslint` 10.12.0 → 10.15.0 and `typescript-eslint` 8.71.0 → 8.73.0, whose new minor versions take `minimatch` 11 (GHSA-g3hv-75wg-m249, fixed only in 11.0.1); no override was needed.
  - `packages/healthydata-client`: `undici` 7.30.1 → 7.30.2. It came with the update of `undici` below, as `pnpm update` moves a direct dependency of that name within its range as well. 7.30.2 is a security release with six fixes in undici's cache and redirect interceptors and its Subresource Integrity check. The client uses only an `Agent` with its certificate (`client-certificate.ts`) and none of those parts, so nothing changes for it; it stays on 7 until #143.
- **Transitive dependencies, through the lockfile**: `fast-uri` 3.1.8 → 3.1.9 and 4.2.1 → 4.2.3 under fastify and ajv (four advisories), `undici` 8.11.2 → 8.12.4 under jsdom (eight advisories), `zod` 4.6.5 → 4.6.7 under the React hooks lint plugin. The other packages that moved are those the updates above require: `@eslint/config-array`, the `@typescript-eslint/*` packages, `find-my-way`, `argparse` 3, `nanoid`, `postcss`, `rolldown` with its bindings, and `@oxc-project/types`. `rolldown`'s WebAssembly binding, an optional dependency installed only where no native binding fits, now names `@emnapi/*` 2.0.0-beta.2 and `@napi-rs/wasm-runtime`.
- **A new lint rule**: `typescript-eslint` 8.73.0 adds `no-unsafe-class-instance-assignment` to its strict type-checked set, which refused the cast of the request's socket to `TLSSocket` in the test server of `packages/healthydata-client/test/client-certificate.test.ts`; the test now checks the socket with `instanceof`.
- **Regression tests**:
  - `apps/app-api/test/markdown-text.test.ts`: the text of documentation of each input of markdown-it's advisories (an unclosed link title over 200,000 lines, and 64,000 or 128,000 unclosed comments, processing instructions, declarations, and CDATA sections in a paragraph) takes less than the 2 s of a view's opening, as a view's read writes the documentation of every label that shows `${documentation}`.
  - `apps/web/test/markdown.test.ts`: the same inputs through the web's renderer with DOMPurify, in jsdom, within the same 2 s.
  - `apps/app-api/test/reader.test.ts`: the search refuses lookbehind (`(?<=a)b`, `(?<!a)b`) as `InvalidSearch`, and a regular expression over the advisory's text of 16,000 characters answers within the 1 s of a search.

## Deviation from the issue

The issue took the search with a regular expression to be exposed to re2js's advisory. It is not: the advisory needs re2js's opt-in flag `LOOKBEHINDS` and a find repeated over one text, and the search sets no such flag (re2js refuses lookbehind without it) and finds once per value. The update stays, as the issue asks for no advisory in `pnpm audit --prod`. Its regression test therefore cannot fail with 2.8.6: it guards the refusal, which is what keeps the search out of the advisory's reach, and the time of the advisory's text.

## Archi

Nothing ported.

## Validation

- With the old lockfile, the ten markdown tests failed: 6.6 to 19.4 s each, against the bound of 2 s. With the new versions, each takes at most 0.73 s; the time grows linearly with the length (the CDATA input doubles from 0.34 to 0.68 s when its length doubles, also without HTML: the brackets of its openers). The re2js test passed with both, as explained above.
- `pnpm audit --prod`: no advisory. `pnpm audit`: two, both of `happy-dom` 20.14.6 in the unit tests, which #139 updates.
- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests.
- The smoke stack with HealthyData `main` at `ec84019`: 150 of 151 smoke steps passed. The step that failed compares HealthyData's contract with the client's snapshot: HealthyData's update to NestJS 11 (its pull request #103, merged the same day) now publishes `/health` with an empty description and a tag, and every WebArchi branch meets it. Issue [#147](https://github.com/SynArch-NL/WebArchi/issues/147) updates the snapshot; this change does not touch the client's contract.
- The GUI tests on a second smoke stack with the same HealthyData: 126 of 126.
- Not changed: the peer warnings of `pnpm install` (`msw` 3 under `@vitest/mocker`, which names `^2.4.9`, and TypeScript 6 under `openapi-typescript`, which names `^5.x`) were there before and are unchanged.

## Known limitations and follow-up

- Updates still depend on someone running `pnpm audit`; #92 adds a configuration for Renovate.
- The remaining advisory, `happy-dom`'s, is #139; the major updates are #140 to #143 and #91.
