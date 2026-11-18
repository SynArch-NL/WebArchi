# Commit summary: the review findings of the patched dependencies

Refs #138. The own review of pull request #148 at `763e46b` (correctness, security, tests, and documentation, each finding then checked by an attempt to refute it) left three findings, fixed here.

## Fixed

- **The time bound of markdown-it's advisory inputs ran among the parallel unit tests** (`apps/app-api/test/markdown-text.test.ts`, `apps/web/test/markdown.test.ts`).
  - Next to the parallel unit tests, timed work took up to five times as long (docs/testing.md). The CDATA input takes 0.73 s, so a loaded run could exceed the 2 s without a regression.
  - The five cases of each app are now performance files, `apps/app-api/test/markdown-text.performance.ts` and `apps/web/test/markdown.performance.ts` (the latter in jsdom), which `pnpm test:performance` runs alone.
  - `vitest.performance.config.mjs` now includes `apps/*/test/**/*.performance.ts`, and the table of test layers in `docs/testing.md` names it.
- **The timing half of the re2js test guarded nothing of the advisory** (`apps/app-api/test/reader.test.ts`). A plain expression over the advisory's text was linear with 2.8.6 as well. The test now checks only that the search refuses lookbehind, on the search's own model, since the refusal comes before any read.

## Refuted

- The client's `undici` 7.30.1 → 7.30.2 would be outside the issue. The issue is that dependencies with known vulnerabilities are on patched versions, and 7.30.2 fixes six published advisories. The client uses none of the changed parts (cache, redirect, integrity).
- The `instanceof TLSSocket` guard could throw inside the test server's handler. The server is `https.createServer`, whose sockets are always TLS sockets, so the guard narrows the type only.
- The advisory inputs are duplicated between the app-api's and the web's tests. They are two apps without a shared test module where such inputs belong, and the comments name each other.
- A view's read parses the whole documentation once per label with `${documentation}`. That linear cost predates this change and grows with the stored text, as every read does.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, dependency rules, and unit tests; the performance tests now run six files, the four of before and the two of the advisory inputs.
- The smoke suite and the GUI tests ran on the first commit (`commit-summary-patched-dependencies.md`); this one changes tests and their configuration only.
