# Commit summary: the contract comparison with Trilibre leaves out its version number

Issue: [#694](https://github.com/SynArch-NL/WebArchi/issues/694).

## Scope

Trilibre has version numbers from 1.0.0 (its [#353](https://github.com/SynArch-NL/Trilibre/issues/353)), and its OpenAPI document names the version. The snapshot of the contract held that number, so the smoke step "Trilibre contract" would fail with every version of Trilibre, also when no route or schema changes.

## Changes

- `scripts/lib/healthydata-openapi.mjs`: the contract leaves out `info.version`, as it already left out `info.title`. A property named `version` in a schema stays.
- `packages/healthydata-client/openapi/healthydata.openapi.json`: the snapshot without the number. Nothing else in it changes, and neither does the generated client.
- `scripts/lib/healthydata-openapi.test.mjs`: two documents that differ only in their version have the same contract.
- `docs/testing.md`, `docs/technology-choices.md`, and `docs/development-agreements.md`: what the snapshot leaves out.

## Validation

- The snapshot equals the rendered OpenAPI document of Trilibre `main` (`fd524bf`, version 0.1.0) and that of its branch with version 1.0.0. This change can therefore merge before Trilibre's.
- `pnpm check` passes. The smoke suite runs in CI.
- A review from three angles (correctness; security; tests and documentation), with a second reviewer who tried to refute each finding. It found two documents that also say what the snapshot leaves out; they follow.

## Left as it is

WebArchi still builds Trilibre from `main`. Whether it builds from a version instead is a decision of its own.
