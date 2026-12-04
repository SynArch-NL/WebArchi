# Commit summary: the installation's values out of the tree (#291)

## Scope

Option 1 of issue #291, as the user decided on 2026-12-04: the values of an installation (`AGENTS.md`, "The installation's own values stay out of Git") and a person's name leave every file of the tree, the commit summaries included, which the clean-up of 2026-11-02 had left as records; a check in `pnpm check` keeps such values out by their pattern; the decision is a row in the ADR index. The branch that the squash merge of pull request #48 was to keep out of `main` was deleted before this workset, by the coordinating session. Option 2, the rewrite of the history, is a later step and not part of this workset: the history of `main` keeps the values until then, so this pull request refers to the issue and does not close it.

## Changes

- **Commit summaries** (eleven, the nine of the issue and the two of its comment): each value became a placeholder in angle brackets (`<preview-name>`, `<domain>`, `<preview-label>`, `<tenant-domain>`, `<first-admin-address>`, `<personal-address>`, `<demo-address>`, `<admin-account>`, `<demo-account>`, `<dns-provider-1>`, `<dns-provider-2>`, `<lan-address>`, `<router-address>`, `<key-tag>`, `<account-id>`, `<brief>`, `<the host's command>`), and a person's first name became "the owner"; the sentences are otherwise unchanged. Each changed summary says on its last line that its values were replaced on 2026-12-04 (#291), without what they were. Replaced, by kind: the preview's DNS name 7 times; the labels and zones under the installation's domain 11 times; the mail tenant's domain twice; e-mail addresses 4 times, one of them a person's twice; account names 6 times; the names of the DNS providers and the registry 34 times; addresses and parts of addresses of the local network 6 times; the ACME account's number and a DNSSEC key's tag once each; a host path and a command on the host once each; a person's first name 4 times. `commit-summary-iteration20c-installation-values-review-fixes.md`, on the issue's list, holds only the unit tests' example address, which the check allows, and is unchanged.
- **The check** (`scripts/lib/installation-values.mjs`, new, run by `scripts/check-docs.mjs`, which is `pnpm docs:check` in `pnpm check` and in CI's documentation-only path): every text file that Git tracks or would add but `archi-master/` fails on an e-mail address outside the names of RFC 2606, an address of a private network (RFC 1918, RFC 6598's shared space, link-local) outside the subnets that the compose files of `infra/docker/` declare (read from them), or a host path into a home folder with a name after it (`/home/`, `/Users/`, a Windows drive's `Users`, also under WSL). A range as wide as its private range (`10.0.0.0/8`) passes. The allow-lists, each entry with its reason: GitHub's Git address in a clone URL, Archi's `@2x` icon file names, the generated exchange schemas, the ranges of HealthyData's development stack and the OneDB-Scheduler named in `infra/docker/README.md`, the unit tests' example addresses in `10.0.0.0/24` and `10.9.0.0/16`, and the smallstep CA's home folder in its container. A finding names file, line, column, and kind, never the value. The check knows no installation's values: it searches by pattern only.
- **Tests:** `scripts/lib/installation-values.test.mjs` (new: each kind failing and passing, the allow-lists, the compose subnets read, the files searched, no value in a finding; the values that must fail are put together at run time, so that the file passes the check); `scripts/lib/check-docs.test.mjs` (the script fails on a value in a commit summary and a test file, ignores `archi-master/`, and prints no value).
- **Test data:** `scripts/lib/preview-mail.test.mjs` held addresses under a real top-level name; its text became that of pull request #376 (#327) for this file, line for line, so that the two would merge without a conflict. #376 was merged meanwhile, and so was `main` into this branch. Its summary, `commit-summary-327-small-defects-access-routes.md`, quoted those two addresses; it now describes them, and says so on its last line.
- **Documents:** `docs/testing.md` (a row in "Test layers" and a paragraph on what the check catches and what it cannot); `docs/adr/README.md` (the row "The installation's values in the history").

## Archi sources

None.

## Validation

- `pnpm exec vitest run scripts/lib/installation-values.test.mjs scripts/lib/check-docs.test.mjs`: 21 of 21. Mutations that each fail a test: an address under a reserved name's subdomain no longer allowed; the compose subnets ignored; the wide-range rule removed; the WSL path removed; the name after a home folder no longer required; either guard against a longer dotted number removed; the script's exit status without the values.
- `node scripts/check-docs.mjs` on the tree: passes after the changes; before them it found 4 e-mail addresses and 4 addresses of a local network in the commit summaries and 17 addresses in `scripts/lib/preview-mail.test.mjs`, and nothing else.
- A search of this workset's diff for each value of the installation that the check cannot know (the names under its git-ignored settings), by count only: none.
- `pnpm check` (the full run, with the new check in it), after merging `main`: clean; 4784 unit tests passed and 2 skipped in 338 files, 20 performance tests in 6 files. Before the merge: 4430 passed and 2 skipped in 314 files.
- Not run: the smoke suite and the GUI tests, as nothing that they run changes; no stack, so no HealthyData commit was used.

## Known limitations and follow-up

- The history of `main`, and the texts of merged pull requests, keep the values until the history is rewritten (option 2 of #291), which waits for the pull requests open now.
- A bare name has no pattern: a person's name, an account name, a host's name, a tenant's domain, or a DNS name such as the preview's passes the check and stays out by review. Since #376 (#327), no test or fixture holds a person's first name.
- A path relative to a home folder (`~/…`) names no user and is not caught; summaries that name the development environment's own paths are out of this workset's scope.
- IPv6 addresses of a private network (`fd00::/8`) are not caught.
