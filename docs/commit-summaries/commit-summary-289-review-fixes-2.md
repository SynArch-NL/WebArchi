# Commit summary: the second review fixes of the paste's source model (#289)

## Scope

The first round of review fixes changed what the fix does (a paste leaves images out where it was refused), so pull request #334 got the agent's own review again, at its head `82a9b41`: six findings, posted as a comment review with one inline comment each. None was a way around the check. Each was tested against the code before anything changed; all six held, two of them in part.

## The findings and what changed

1. **The compound test's positive half could not fail:** the editor's model already held the image from the test before it. **Changed:** the compound pastes into a new model, which is shown to hold no image first, and the copied image's bytes are compared.
2. **The models of a compound were asked all at once, without a bound,** which the first round had introduced: a compound of a thousand pastes, each with its own model's name, started a thousand searches in HealthyData at once. **Changed:** they are asked one after another, as the operations of a compound are built, so a paste adds at most one search to the reads it makes anyway. That every answer enters the kept roles is as for every request that names a model in its path; not changed.
3. **The walk over the contract, the net for a later operation that names a model, looked for four key names as plain texts in the operations alone.** **Changed:** it walks every request body of the OpenAPI document, through `anyOf`, `oneOf`, `allOf`, array items, and additional properties, for a text, also a nullable one, under a name that speaks of a model or a template, and expects exactly the four that exist with how each is authorised. It still goes by names, which the test and ADR-0021 say.
4. **Two limitations of the first round's summary were still work without an issue.** **Changed:** the retry has its test: the editor by itself over two models in memory, with a collision between the dry run and the commit; the caller is asked twice, and with the right gone at the second question no image is stored (with it at both, the image is). That the answer of a paste does not tell what it left out is issue #335, and the first round's summary names both.
5. **A decision on security and a contract was a row of "Other decisions".** **Changed:** it is ADR-0021, "A model that a request names outside its path", with the three options, the choice, and why the refusal was dropped; the row in the second table is gone. The ADR says that the choice between a refusal and leaving out was the agent's within the issue, and that the owner sees it with the pull request.
6. **The paste walked its snapshot a second time for a value that the rights already give.** **Changed:** the paste reads the other model when the rights hold the snapshot's model. The rights hold nothing but what `copySourcesOf` named and the caller answered for, so the result is the same.

## Changes

- `apps/app-api/src/models/operations.ts`: the questions one after another; the paste reads by the rights alone.
- `apps/app-api/test/paste-source-access.test.ts`: 14 tests; the compound into a new model, the walk over the whole contract, and the two tests of the collision.
- `docs/adr/0021-a-model-named-outside-the-path.md`, the index, and the references to it in `AGENTS.md`, the development agreements, and two comments.
- `docs/commit-summaries/commit-summary-289-review-fixes.md`: its two limitations name the issue and this round.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3375 unit tests with 2 skipped, and the 20 performance tests.
- Not run again: the smoke suite and the GUI flow, which passed on the head before this commit (HealthyData `main` `f6071c6`). This commit changes the order of the questions and how the paste finds its model, not what a paste answers; the smoke step for the paste and the whole suite run in CI on the pull request.

## Known limitations and follow-up

- #335: a paste tells which images it left out.
