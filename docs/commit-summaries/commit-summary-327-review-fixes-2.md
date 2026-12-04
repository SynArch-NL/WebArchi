# Commit summary: the second review of the small defects of the access routes (#327)

## Scope

The agent's second review of pull request #376, of the commit of the first review's fixes (`1150cf9`), which changed runtime behaviour in one place: a signed-in user's IRI goes to HealthyData as `x-on-behalf-of` in its URI form. One reviewer read that commit for correctness, security and tests, and documents and rules, and tried to refute its own candidates.

## Outcome

One finding, low; six candidates refuted:

- The actor in `x-on-behalf-of` differs from before for an ASCII base, or the fallback outside a request is no longer the system actor: refuted by reading the actor holder, the configuration, and the server's wiring; the value is the same string in every situation.
- Something compares the header's actor with the provenance's, which differ in form for a base beyond ASCII: refuted; nothing does.
- The test harness uses a copy of the server's wiring: refuted; it calls the same function. The server's own line has no test that fails with the earlier wiring put back in that one file, which the first summary already says ("against the stand-in only").
- The bound of 215 characters is not the longest base that works: refuted against HealthyData's limit.
- The first commit summary was changed beyond factual errors; the change to `AGENTS.md` touches the shared block: both refuted (the block is byte for byte that of `main`).

**The finding (P3):** ADR-0016, the summary of the first review's fixes, and the pull request's description said that under a base IRI beyond ASCII the provenance names the IRI as stored "as for the system actor". That holds for a model's provenance only: the access records that the system actor writes (who made a user, linked an identity, or gave a grant) name its percent-encoded form, as on `main`. Nothing compares the two forms; the sentence was wrong, not the behaviour. **Changed:** the sentence, in the three places.

No code or test changed. No Archi source is involved.

## Validation

- By the review, at `1150cf9`: the test files of the actor's form, the configuration, and the session routes of the app-api (85 tests).
- Not run again: `pnpm check` and the smoke suite, which passed on `1150cf9` (4430 unit tests with 2 skipped, 20 performance tests; 163 of 163 smoke steps and the GUI flows `session`, `admin-users`, `access`, and `sso` with HealthyData `main` `f6071c6`); this commit changes documents only.

## Known limitations and follow-up

- Personal data and an installation's values in earlier commit summaries: issue #291, which this pull request neither adds to nor takes from.
