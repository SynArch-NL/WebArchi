# Commit summary: the review fixes of the limits on signing in (#296)

Refs #296, pull request #581. It builds on `docs/commit-summaries/commit-summary-296-sign-in-limits.md`.

## Scope

The findings of the agent's own review of pull request #581: twenty findings (nine P2, eleven P3), and no candidate refuted. All twenty are fixed. Two more changes to the sign-in are listed after them. [ADR-0017](../adr/0017-email-login-and-one-time-codes.md), "The limits on signing in", says what holds now.

## Findings and what changed

- **A flood of requests for other addresses made the counts per address forget** (P2, two candidates). The two counts of every client together at one address have 65,536 places each, and an address has the place that a keyed hash gives it, under a random key of the process (`addressPlace`, `apps/app-api/src/access/rate-limit.ts`). Nothing counted is forgotten before its window has passed, so the ceilings of an address hold. The other counts keep the 10,000 keys counted last, as before. The ADR's "Memory" has what it costs and what a flood can still do.
- **One IPv6 connection was up to 65,536 clients** (P2). A client is the first 48 bits of an IPv6 address, everywhere in the app-api (`client-address.ts`). The price is in the ADR: the neighbours of a provider that hands out less share one count, as those behind one IPv4 address do.
- **A refused "Send Another Code" did not tell its wait when a code was tried before** (P2). A request for another code takes the message about the code before away, so that its own answer shows (`apps/web/src/session/LoginScreen.tsx`).
- **`clear-limits` repeated a break-glass that is still on** (P2, two candidates). The command asks the app-api's container for `WEBARCHI_BOOTSTRAP_ADMIN_RESET` first, and refuses before anything changes while it is on, or cannot be read. It names the update that starts the app-api without it, which clears the limits too (`scripts/lib/clear-limits.mjs`).
- **The password dialog did not tell the wait** (P3, two candidates). The sign-in screen and the dialog share one text for it (`apps/web/src/session/tooManyAttempts.ts`), where the change is required and where the menu opens it.
- **`Retry-After` was not among the headers exposed through CORS** (P3). It is (`apps/app-api/src/app.ts`).
- **A success that forgets the client's failures, or its wrong codes of the day, failed no test** (P2). Two tests hold both, with a sign-in by password and one by code.
- **The IPv6 network as one client was tested at the entry of a code only** (P2). The password sign-in, the request for a code, and the password change have a test each.
- **No test told an eight-digit code from a weaker one of the same form** (P2). Three hundred codes are drawn: one is below 10,000,000, and one is 90,000,000 or more.
- **An address that strangers share was missing from what a stranger can still do** (P3). The ADR names the address translation of a mobile provider and the neighbours in an IPv6 network, what they refuse and for how long, and the ways around it.
- **No test held that the longest wait is told** (P3). One does, and another states every limit's number as the ADR has it.
- **The wait of `clear-limits` on production and the demo was run by no test** (P3). One runs it for both up to the missing root of the CA. The first commit summary said that the unit tests cover the four stacks, and says now what they run.
- **Section 2.4 of the authentication plan stated the replaced limits** (P2), and so did its risk on scrypt. Both point to section 9.3 and the ADR.
- **The plan gave the verification mails the limits of the requests for a code** (P2). It says that they have limits per address of their own.
- **The header of `session.ts` put the verification mail under the limits per pair** (P3). It tells the two apart.
- **The chance in a year at an address not verified yet is 0.55 %, not 0.6 %** (P3). The ADR's column has two decimals, and the plan's decision 9.3 the same number.
- **What the fifty requests of an address refuse, and for how long, was wrong** (P3). The ADR and the plan say that they refuse requests for a code, for as long as the clients go on asking for fifty in every 24 hours.
- **The operator's text on `clear-limits` left out a part of what the restart ends** (P3). `docs/testing.md` and the command's last line name the sign-ins through the provider that wait for an admin; the document also names the requests during the restart.
- **The header of `clear-limits.mjs` said that no file of the stack is read** (P3). It names the root of a hosted stack's CA, and without that root the command says that whether the app-api serves again could not be checked.
- **The contract of single sign-on did not say how an IPv6 client counts** (P3). Both routes do, with one text that the sign-in routes share.

## Also changed

- The changes of a password under way are counted per user on every path: five at once also of those that need no current password, with `429` and `Retry-After` beyond them. The route's description says so.
- An attempt ends with the request, however that ends: the three routes that make one do its work in one place (`duringAttempt`, `rate-limit.ts`). A storage that does not answer is a `503` at every step of the sign-in.

## Comparable places checked

- **The other counts that forget the oldest key:** those of a client and of a pair need as many other clients to forget one, and those of the verification mails and of the wrong current passwords have keys of stored users only.
- **Both shells:** they share the sign-in screen and the password dialog.
- **Other answers `429` that the web shows:** the app-api gives the code `TooManyAttempts` at the routes of the sign-in, the password, and single sign-on alone; the last is a navigation of the browser.
- **The edge of the web:** this branch holds no rate of nginx yet. The one of pull request #578 counts an IPv6 client by 64 bits, and follows once that pull request is merged.

## Archi

Nothing ported.

## Validation

- `pnpm check`: passed, 402 test files with 6,108 tests passed and 2 skipped, and the 32 performance tests.
- The smoke suite on a fresh smoke stack with Trilibre at `main`, `0c7ab0c`: 171 of 171 steps passed, `clear-limits` among them, which asks the real container for the break-glass. The GUI flows of the session, the account in the touch shell, single sign-on, and the administration of users: 17 tests passed.
- **Twenty-eight mutations,** each caught by a test. In the limits: the failures, and the requests, of an address in a count that forgets; a fixed key for the places; 256 places; a place per case of the address; an IPv6 client by 64 bits; the whole address at each of the four routes; a success that forgets the client, or its codes of the day; the shortest wait told; forty requests of a client; and four verification mails. In the codes: one in a million, and none that begins with a zero. In the web, the contract, and the scripts: the message of a code that stays; the dialog without the wait; `Retry-After` not exposed; a restart with the break-glass on, or not known; and the waits of the local and the hosted stacks exchanged. Five more in the changes and the attempts under way.
- The memory of the counts was measured with every place in use: 10 MB with one time in each, 28 MB with fifty requests, and 64 MB with a hundred failures.
- Not run: the rest of the GUI suite, which CI runs, and `clear-limits` on the preview, the production stack, and the demo.

## Known limitations and follow-up

- What a flood, and five or more clients together, can still do is in ADR-0017.
- The web's nginx has no rate per client on `main` yet; it is to count an IPv6 client by the same 48 bits once pull request #578 is merged.
