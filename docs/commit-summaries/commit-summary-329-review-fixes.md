# Commit summary: code, exports, and dependencies that nothing uses are removed, the review fixes

## Scope

Issue #329, pull request #433: the findings of the agent's own review of the head `21f9a8d`, with a refutation pass. Ten candidates; seven hold after the refutation (two P2, five P3), all handled below; three were refuted.

## Fixed

- **P3: the smoke suite's check of the client certificate read `ClientCertificate.validTo`, which the first commit removed** (correctness-1). `checkClientCertificates` names the expiry when HealthyData refuses the certificate alone, and reads it from the object that `healthyDataAccess` opens, a `ClientCertificate` or its subclass `ScriptsCertificate`; without the getter the hint never appeared. The getter is back as it was on `main`, with its line in the package's test. `scripts/lib/healthydata-certificates.test.mjs` gains a test that passes the real class, with a certificate of one day (`makeForeignCertificate`) and the clock two days on: it fails without the getter (tried). The first commit summary's line that listed the getter as unused is corrected there.
- **P3: the secrets table of `infra/docker/README.md` pointed at step 6 of the removed one-time step of W6** for `--new-secret postgres-password` (correctness-2). The row now says that the volume keeps the password that initdb set, which nothing takes (no `pg_hba.conf` line over TCP takes a password, and the local socket trusts), and the block below the table gives the command that sets the new value in the volume over the local socket (W6's step 6 as one pipe; tried on a throwaway `postgres:16-alpine` without network).
- **P2: comments still described the removed roles check and the one-time step** (correctness-3, docs-rules-1). The header of `scripts/lib/healthydata-database.mjs` says what `scripts/stack.mjs` and `scripts/lib/stack-secrets.mjs` take from it now, and that no check reads the roles of an existing volume any more; the four compose files and `infra/docker/postgres.Dockerfile` say that the roles come from the init script on a new volume and that no volume of before W6 remains.
- **P3: the HealthyData authentication plan described the switch checker and the roles guard in the present tense** (correctness-4, docs-rules-4). Both entries are in the past tense and say that they went with #329; the refusal of a HealthyData without the role files, which stays, keeps the present tense.
- **P3: ADR-0015 changed for #329 without an entry in its header** (docs-rules-5). An `Amended:` line for 2026-12-06 names what changed, as the line for #308 does.
- **P3: the web's `thumbnailNumbers` pointed at the exchange package's copy, which the first commit removed, and the template module's header still named the numbering among its ports** (docs-rules-7). The web's comment names Archi's source of the rule and says that the exchange package keeps no copy; `packages/exchange/src/template/template.ts` names the numbering as the web's, in `apps/web/src/templates/thumbnails.ts`.
- **P2: follow-up work without an issue, and code for installations of before iteration 20c without a reason** (docs-rules-3). Each item now links an issue or gives its reason:
  - The barrels that still publish the internals of modules partly used outside: #92 is about installing knip, not about the entries, so the follow-up is #ISSUE-barrels, linked in the first commit summary.
  - The store's refusal to name a user for an address that two users hold (`userByEmail`) stays, now with its reason in the code: the registry keeps addresses unique (`guardEmailFree` under its lock), but no shape of OneDB does, so a write past the registry (another client of HealthyData, a restored copy) fails closed there rather than signing one of them in by chance. Its comments and the test's name in `apps/app-api/test/bootstrap.test.ts` no longer tie it to the installations of before iteration 20c, which no longer exist.
  - The address that the shapes, the user contract, and the web leave optional for users of before iteration 20c, with ADR-0017's refused `sh:minCount 1`, stays for now: making it required is an addition to the shapes and a change of the contract, not a removal, so it is outside #329's scope. It is #ISSUE-email-required, linked in the first commit summary.

## Refuted

- **Decision 9.9 of the end-user authentication plan still records the address given to an existing admin** (docs-rules-2): the row is the dated record of a choice of 2026-11-02, and the prose of the same decision, which describes the behaviour, says that it lasted until no installation of before iteration 20c remained.
- **`docs/testing.md` says that `admin` gets an owner grant on every model without one** (docs-rules-6): `admin` there is the level, and the adopting owner is still the bootstrap admin, else the first enabled admin.
- **The second commit edited the first commit's summary** (docs-rules-8): the summary lacked the HealthyData commit of its smoke run and the pinned total of the long paragraphs, which AGENTS.md lets an earlier summary get; both commits are in the same unmerged pull request.

## Archi sources

None ported. The comments of `apps/web/src/templates/thumbnails.ts` and `packages/exchange/src/template/template.ts` name `SaveArchimateModelAsTemplateWizard.createZipFile`, as before.

## Validation

- Targeted: `scripts/lib/healthydata-certificates.test.mjs` (12 tests; the new one fails with the getter removed), `apps/app-api/test/bootstrap.test.ts` and `apps/app-api/test/access-store.test.ts` (28 tests).
- `pnpm check` on the tree of this commit: passed (362 test files, 5259 tests, 2 skipped; the scripts' 7 files, 24 tests; lint, types, dependency-cruiser, `pnpm generate:check`, and `pnpm docs:check`).
- The smoke suite (`pnpm smoke:integration`) on a fresh smoke stack with HealthyData at `7befee5649575969492edeeb7a3d47a11d9b09bf` (`origin/main`, `pnpm healthydata:check`): 165 of 165 steps passed, the check of the client certificate among them.
- The README's command for the superuser's password: on a throwaway `postgres:16-alpine` without network, it set the password from the container's environment.
- **Not run:** the GUI suite; nothing that these fixes change is rendered (the web's change is a comment).

## Known limitations and follow-up

- #ISSUE-barrels: the package entries name what they publish.
- #ISSUE-email-required: every user has an address, which the shapes and the user contract require.
