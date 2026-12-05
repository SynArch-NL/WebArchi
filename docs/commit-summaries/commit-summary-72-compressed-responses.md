# Commit summary: the web serves compressed responses (#72)

## Scope

Issue #72, workset F6 of the performance plan (`docs/performance-plan.md`, section 4.7). The branch is `perf/72-compressed-responses` from `main` at `9e5e9fc`.

nginx served everything as it was: a view of 500 objects as 540 kB of JSON, and the scripts of the web uncompressed.

## Changes

- **`apps/web/nginx.conf`:**
  - `gzip` for `application/json`, `application/javascript`, `text/javascript`, and `text/css`, beside nginx's own `text/html`;
  - a request that came through a proxy, which nginx knows by its `Via` header, as well (`gzip_proxied any`). (Corrected after the agent's review: this line first said that `gzip_proxied` makes nginx compress the app-api's answers, which nginx gzips either way.)
  - `Vary: Accept-Encoding` (`gzip_vary`), level 5, and nothing below 1 kB.
- **What stays as it is, on purpose:**
  - a model's event stream (`text/event-stream`, ADR-0019): its events must reach the browser as they are written, and a gzipped stream is held back;
  - images: they are compressed already, and their ETags answer conditional reads, which gzip would weaken from strong to weak.
- **The stack smoke suite** (`tests/integration/smoke-suite.mjs`, "web serves scripts, styles, and JSON gzipped when the client accepts it"):
  - the main script, its style, and the metamodel's JSON are gzipped, with `Vary: Accept-Encoding`, for a client that accepts it;
  - they are served as they are, with the same bytes, for one that does not;
  - a model's event stream carries no encoding.
- **Documents:**
  - `docs/testing.md`: the smoke table;
  - `infra/docker/README.md`: "The web";
  - the plan's section 4.7, with the sizes.
- The same configuration serves the smoke stack, the preview, and the production stack. The production stack gets it at its next update.

No Archi source is involved.

## Measurement

On the smoke stack, the same build without and with gzip:

| | Without | With gzip |
| --- | --- | --- |
| The view of 500 objects (JSON, `pnpm measure:drag` S5, `transferSize`) | 539,662 bytes | 51,063 bytes |
| The main script (`curl`) | 289,708 bytes | 89,451 bytes |
| The workbench's script, loaded when a model opens | 547,985 bytes | 135,933 bytes |
| The main style | 3,412 bytes | 1,291 bytes |

The analysis of 2026-11-06 counted one main script of 599 kB; the web has split its scripts since. The read of the view of 500 objects took 201 ms at the median, against 213 ms without gzip the same day: compressing costs no time that shows on this machine.

## Validation

- `pnpm check` passed: 3215 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 152 of 152 steps passed, the new one among them;
  - `pnpm measure:drag` S5, as above;
  - `pnpm test:gui --trace off views live-updates library touch-shell-library`: 27 passed in parallel, and 2 alone. Among them are the live updates, whose event stream goes through nginx.

## Known limitations

- The Open Exchange export (`application/xml`) stays uncompressed: #242.
