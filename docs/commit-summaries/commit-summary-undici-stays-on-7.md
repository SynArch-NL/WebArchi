# Commit summary: the HealthyData client stays on undici 7 until Node 26

Closes #143.

## Scope

#143 asks whether `packages/healthydata-client` can move from `undici` 7 to 8 (8.12.4 or later), or why it stays on 7 and until when. It stays on 7. This workset records why, in a row of the decision table in `docs/adr/README.md`; no code or dependency changes.

## Assessment

- The client gives Node's own `fetch` an undici `Agent` as its `dispatcher`, carrying the client certificate and the stack's CA (ADR-0015, `client-certificate.ts`). Node's documentation asks for an Agent of the same major version as the undici bundled in Node. Node 24, which the repository runs, bundles undici 7 (the trial ran on Node 24.22.2, with undici 7.30.1; 24.22.3 has 7.30.2). Node 26 bundles undici 8 (26.13.1: 8.12.4).
- A trial with undici 8.12.4 confirmed it: four of the client-certificate tests that call a TLS server through Node 24's `fetch` failed with "fetch failed: invalid onRequestStart method", because Node's undici 7 does not accept the handler interface of an undici 8 Agent. The trial was reverted.
- Moving to undici 8 on Node 24 would mean using undici's own `fetch` instead of Node's, which changes every call path of the client and its `openapi-fetch` wiring. That buys nothing while undici 7 is supported: undici's support table ties 7.x to Node 24 with an end of life on 2028-04-30, and no advisory concerns 7.30.2.
- The client therefore moves to undici 8 together with Node 26, which #91 covers. The tests above fail at once if the majors of Node's undici and the client's undici differ, as the header comment of `client-certificate.ts` already says.

## Acceptance criteria of #143

- The client presents its certificate and checks HealthyData's against the stack's CA. The existing tests cover this, among them "refuses HealthyData's certificate when it does not chain to the root given" (`packages/healthydata-client/test/client-certificate.test.ts`), in which the client is given another CA's root and refuses the server's certificate, which does not chain to it. The smoke suite covers it against HealthyData too.

## Archi

Nothing ported.

## Validation

- The undici 8 trial above, with `pnpm exec vitest run packages/healthydata-client` (4 failed with 8.12.4; all pass with 7.30.2 after reverting).
- No smoke run: no code, dependency, or contract changes; only `docs/adr/README.md` and this summary.
- `pnpm check`.

## Known limitations and follow-up

- #91 (Node 26) has to move `undici` in `packages/healthydata-client` to 8 in the same change; its scope says so.
