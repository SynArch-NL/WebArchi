# Commit summary: contributions from others come in under a contributor licence agreement

Closes #525.

## Scope

The owner decided that a contribution from someone else comes in under a contributor licence agreement that grants a licence and leaves the copyright with the contributor, checked by a job of the repository's own CI. This workset records the decision, adds the agreement and how to sign it, and adds the check.

## Changes

- **`docs/cla/agreement.md`:** the agreement, version 1.0: the Harmony Individual Contributor License Agreement 1.0 (CC BY 3.0) with its fifth option for the licences that the owner may use, under Dutch law. `THIRD_PARTY_NOTICES.md` attributes it and lists what was changed.
- **`CONTRIBUTING.md`** (new): what a contribution from outside needs, the agreement in short, how to sign, and what to do with work that is not the contributor's.
- **`scripts/check-contributor-agreement.mjs`,** with its rules in `scripts/lib/contributor-agreement.mjs`: fails a pull request whose author has to sign and did not, with the file to add, or who changes anything in `docs/cla/` but their own signature. The owner and bots do not sign.
- **`.github/workflows/ci.yml`:** the job `contributor-agreement` ("Contributor licence agreement"), which only a draft skips, and which the required check `CI result` needs. This changes what the gate of `main` asks: one job more.
- **Tests:** `scripts/lib/contributor-agreement.test.mjs` (who signs, the signature, the judgement, the text in `CONTRIBUTING.md` against the one that the check reads, and the script run on temporary repositories with an event as GitHub writes it), and the new job in the lists of `scripts/lib/ci-workflow.test.mjs`.
- **Documents:** ADR-0024 and its row in the index; the job in `docs/testing.md` and `docs/development-agreements.md`; the rule and its check in `AGENTS.md`; a row and a sentence in `README.md`.

No Archi source is ported.

## Validation

- `pnpm check`: green (5832 unit tests and 32 performance tests; generators, typecheck, lint, format, documents, and architecture rules).
- The job itself runs for the first time on this pull request, whose author is a bot, so there it shows the case that passes without a signature; the tests run the other cases.
- No stack test was run, so no HealthyData commit applies: no app, package, contract, fixture, or stack changes. No smoke test, GUI test, or frozen drawing is affected, and the preview needs no update.

## Known limitations

- The agreement has not been reviewed by a lawyer; ADR-0024 advises that before the repository is published.
- The owner's side is named SynArch. If the legal name is another, it has to be changed before the first signature.
- The check asks the author of the pull request, not the author of each commit, and knows an account by its name (ADR-0024, Consequences).
