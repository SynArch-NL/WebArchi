# Commit summary: nginx and the app-api count the same client (#296)

Refs #296, pull request #581. It builds on `docs/commit-summaries/commit-summary-296-review-fixes-2.md` and on pull request #578 (#303), which gave the web's nginx a rate for the session routes and which the merge before this commit brought in.

## Scope

A client is the same for the rate of the web's nginx and for the app-api's limits on signing in: an IPv4 address, or the first 48 bits of an IPv6 address. The documents say in one place each how the two stand to each other. This is the follow-up that the two rounds of review fixes named.

## Changes

- **`apps/web/nginx.conf`:** the map `$client_network` gives the first 48 bits of an IPv6 address. An IPv4 address in the form of an IPv6 one counts as that IPv4 address. The rate, what may come at once, and what is not counted are as #303 set them.
- **`scripts/lib/web-config.test.mjs`:** a test holds the two keys to each other. Eighteen written addresses, of seven clients, fall into the same groups by the app-api's `clientOf` and by the patterns of `nginx.conf`: IPv4, IPv6 in several forms, IPv4 in the form of IPv6, and addresses that only look like that form. The bytes that nginx has of each address stand in the test, written out, so it needs no nginx.
- **The smoke suite** (`tests/integration/smoke-suite.mjs`):
  - The step on the web's rate sends 300 calls from as many networks (/64) with the first 48 bits in common, which share one count. It also sends 100 calls from an IPv4 address and 100 from the same address in the form of an IPv6 one, which share one too. This holds what the unit test cannot: that nginx itself reads such an address in the same way.
  - The step on the login limit names another client by an address of its own, 203.0.113.30, so that neither step spends the other's count.
  - The floor of passed steps is 157, for the two steps of #303 and the one of #296.
- **Texts:**
  - [ADR-0017](../adr/0017-email-login-and-one-time-codes.md), "The limits on signing in", and `infra/docker/README.md`, "The web", say how the two layers stand to each other: nginx bounds the calls, and the app-api the failures, the codes, and the starts through a provider.
  - The README has one paragraph on an installation where every client shares one address, for both layers.
  - ADR-0016, `docs/testing.md`, `docs/development-agreements.md` (§7, on `429`), the header of `infra/docker/web-config.sh`, and the comments of `client-address.ts` and `tooManyAttempts.ts` agree with it.
  - The line that `pnpm stack:preview:update` prints when nginx trusts no proxy names both the limits and the rate (in the merge).
- **`docs/commit-summaries/commit-summary-296-review-fixes.md`:** the sentence on the changes of a password under way states the rule as ADR-0017 has it.

## A decision

- **One client for both layers.** Chosen: nginx counts as the app-api does, so that "one client" means one thing in every document, and a test holds it. The price is the one that ADR-0017 names for the app-api: the neighbours of a provider that gives less than a /48 share one count, as those behind one IPv4 address do. Not chosen: a client of its own for each layer, which takes two explanations and tells an operator two different things about the same address.

## Archi

Nothing ported.

## Validation

- `pnpm check`: passed, 409 test files with 6,521 tests passed and 2 skipped, and the 32 performance tests.
- The smoke suite on a fresh smoke stack with Trilibre at `main`, `0c7ab0c`: 173 of 173 steps passed. On the web's rate, 199 of 300 calls from one IPv6 network were refused, and 99 of 200 from one IPv4 address in two forms. The GUI flows of the session, the account in the touch shell, single sign-on, the administration of users, and the content security policy: 22 tests passed.
- **Seven mutations,** each caught by the test of the two keys: nginx by 64 and by 32 bits, without the IPv4 form, with that form after the network, and with a dot for any byte; and the app-api by 64 bits, and without the IPv4 form.
- Not run: the rest of the GUI suite, which CI runs, and the preview, the production stack, and the demo with this configuration.

## Known limitations and follow-up

- What a flood, and five or more clients together, can still do is in ADR-0017.
