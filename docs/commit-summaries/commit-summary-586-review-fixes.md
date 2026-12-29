# Commit summary: the review fixes of what the event stream missed (#586)

The findings of the agent's own review of pull request #652: two P2 and four P3. All six held in the refutation, and no candidate was refuted. Four are fixed in the code, the texts, or the tests; of the other two, one is fixed in part and one is an issue of its own, and ADR-0019 names what remains.

- **An own edit made while the model's read fails hid a change that no stream told** (P2, #607). The storage is in trouble then, and may store a change without an answer for the app-api, which tells nobody. #607 did not count such an edit as known; the first commit dropped that for an edit under an open stream. It holds again, in the one rule of `knownChange.ts`: such an edit puts in doubt what is known, so nothing becomes known after it until the next comparison, which has everything read again. This replaces the second choice of the [first commit summary](commit-summary-586-what-the-stream-missed.md).
- **The OpenAPI document told a client to compare the `hello` with the last change that it read** (P2), which is the defect of this issue. It says now what a client has to compare with, and what makes a last change known. The document and the client are generated again. This settles the second limitation of the first commit summary.
- **A stream that ends during a check of the access dropped what it held without a word** (P3). When the app-api stops, the stream now ends with `access`, as after a check that answers no, so that the web does not count its own edits as known. It does so whether anything is held or not, as a caller who lost the grant does not learn that the model was changed. **Not fixed:** a connection that breaks during a check, as nothing can be told over it. ADR-0019 names that limit.
- **A change between the first reads of a model that opens is missed** (P3). **Not fixed here:** `main` has the same, and it is work of its own ([#656](https://github.com/SynArch-NL/WebArchi/issues/656)). ADR-0019 names the exception, and the first commit summary links the issue.
- **ADR-0016 still compared the answer after a failure with the last change from before it** (P3). It names the last change that the web knows now.
- **No test held that a change that the stream told stays known after an `access`** (P3). One does now.

ADR-0019 also says that a change stored without an answer for the app-api is told by no stream, and is missed when a later change becomes known after it while no read of the model fails. `main` has that too.

## Tests

- `answeredAgain.test.tsx`: the tests of #607 are those of `main` again. New: a folder that somebody else renamed, and that no stream told, shows after an own edit made while the model's read fails, also when the stream breaks and opens again before the model is answered, and is read once.
- `knownChange.test.ts`: the doubt after such an edit, what ends it, and that a change told while the read fails is known without one; and the last change told, after an `access`.
- `model-events-held.test.ts`: what a stream tells as the app-api stops, during a check that held a change, during one that held nothing, and without a check.
- Each of these changes to the code makes at least one test fail: an own edit that never puts in doubt; a change told, or another own edit, that counts within the doubt; an answer that does not end it, or a doubt that never ends; a change told that an `access` takes back; and a stream that tells no `access` as the app-api stops, tells it only when something is held, or tells it at every end.

## Validation

- `pnpm check` passes: 8,880 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite. It passed before these fixes (Trilibre `fd524bf`), and the pull request's CI runs it on the head, with the whole GUI suite.
- One test of `answeredAgain.test.tsx` that these fixes do not touch, that of a tree folder that is gone (#646), failed once on a busy machine and passed in every run after it, the full check included.

## Known limitations

- What the web still misses is in ADR-0019: the two limits above, and #656.
