# Commit summary: review fixes of the tools without a known advisory

Refs #661, pull request #662.

## Scope

The fixes of the pull request's own review, which covered correctness, security, tests, and documentation. It had five findings (P3), and all of them are fixed.

## Main changes

- `pnpm-workspace.yaml`: each override takes only the versions that have an advisory. Without that bound, a later release of the generator that asks for `js-yaml` 5 would have got 4.3.3 without a word. The versions in the lockfile stay the same; only its list of overrides changes.
- The same file says when an override can go in a way that holds for `htmlparser2` too, which does not name the packages that ask for it.
- The summary of the update names the command that shows what a package asks for, and says of `ajv-formats` what changed.
- The pull request's text says that the tests of the app-api use the SHACL engine too, and not those of the installer alone.

## Archi

Nothing ported.

## Validation

- `pnpm install --frozen-lockfile`, `pnpm audit` (no known vulnerabilities), `pnpm generate:check`, and `pnpm docs:check` pass. The packages in the lockfile are the same as at the full `pnpm check` of the update, so it was not run again.
- CI runs the smoke suite and the GUI tests against Trilibre `main`, at the time of this commit `fd524bf`.
