# Commit summary: the semantic installer runs n3 2

Closes #142.

## Scope

`packages/semantic-install` parses the semantic assets with `n3` at run time. It moves from 1.26.0 to 2.13.12, so that a later fix that only lands in 2 does not have to wait for a major update.

## Changes

- `packages/semantic-install/package.json`: `n3` `^2.13.12`, with the lockfile.
- No code change. The only breaking change of n3 2.0.0 replaces RDF-star with RDF 1.2 (triple terms, reified triples, directional language tags, `VERSION`); the installer only parses plain Turtle and uses `DataFactory`, which are unchanged. The breaking changes listed after 2.0 belong to the 3.0 alphas, which this does not take.
- `@types/n3` stays at `^1.26.0`: there is no `@types/n3` for 2, and n3 2 ships no types of its own. The installer uses only `Parser` and `DataFactory`, whose signatures did not change; the typecheck passes.
- The `@rdfjs` packages do not need to move.
- Not changed, as the issue says: `shacl-engine` 1.1.2 in the installer's tests stays on HealthyData's version and still brings n3 1.26.0 through Comunica, so the lockfile now holds both versions of n3. Only the tests use the old one.

## Archi

Nothing ported.

## Validation

- Every asset in `SEMANTIC_ASSETS`, parsed with n3 1.26.0 and with n3 2.13.12 using the installer's options, gives the same quads in the same order (a one-off comparison script, not committed): 411, 482, 15375, 418, 162, 79, 375, and 181 quads.
- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests (the installer's 94 tests among them).
- In one session on a fresh smoke stack with HealthyData `main` at `b9b68fa`: `pnpm smoke:integration`, the step "the semantic assets are installed" among them, and `pnpm test:gui`.

## Known limitations and follow-up

- `@types/n3` describes n3 1. If n3 changes a signature that the installer uses, the typecheck will not show it; the installer's tests will.
