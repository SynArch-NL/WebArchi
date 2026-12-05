# Commit summary: the third review of the failures that are logged (#308)

## Scope

The agent's third review of pull request #366, of the commit of the second round's fixes (`9d4d8df`), which built the mail transports' errors anew before they are logged and let only a real storage failure of the access data answer `503`. A light, focused review, as the pull request had two full ones: one reviewer read that commit, ran the real app and the real mailers against stand-ins that fail, and tried to refute its own candidates.

## Outcome

One finding, low; four candidates refuted:

- A real storage failure that arrives in another error class would now answer `500`: refuted over sixteen kinds of failure on six routes (a network failure, a timeout, an abort, a TLS or DNS failure, an answer that is no JSON or is cut off, a broken stream, a `5xx`): each answers `503`. Only an answer `2xx` with valid JSON of another shape answers `500` on a read, which is a mismatch of the contract and no outage.
- A kept field of a mail error could still carry the address, a code, or a secret: refuted over 53 cases of a hostile mail server through the real mailer and logger, and 11 of the other transport; no marker text was in any line.
- The other transport's kept error code could be an address written with dots: true of the pattern, but the body comes only from the two fixed endpoints of the mail service, and the documents claim no more than the form of a code.
- The new tests might not fail under the mutations that the summary names: they fail as named.

**The finding (P3):** the summary of the second round's fixes counted 47 places that call `accessFailureOf`; there are 23 (13 in `access/store.ts`, 10 in `access/grants.ts`). The claim that the number supports holds. **Changed:** the number, in that summary, as a factual error.

No code, test, or other document changed. No Archi source is involved.

## Validation

- By the review, at `9d4d8df`: the three changed test files (142 tests) and three mutations of them; the probes named above.
- Not run again: `pnpm check` and the smoke suite, which passed on `9d4d8df` (3851 unit tests with 2 skipped, 20 performance tests; 161 of 161 smoke steps and the session flow with HealthyData `main` `f6071c6`); this commit changes two documents.

## Known limitations and follow-up

- As in the summaries before: what answers below `500` hold is issue #238.
