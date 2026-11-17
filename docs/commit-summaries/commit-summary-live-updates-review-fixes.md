# Commit summary: the review findings of the event streams

Refs #145. The fixes of the own review of pull request #146: a COMMENT review with eight candidates, each checked against the code before any change. Five remained as findings and are fixed here; three were refuted.

## Findings fixed

1. **The hijacked stream dropped the headers that hooks set** (`apps/app-api/src/routes/model-events.ts`).
   - `reply.hijack()` and `raw.writeHead` wrote only the stream's own headers. The CORS headers of `@fastify/cors` were lost, so another shell could not read the stream cross-origin.
   - The stream now writes the reply's headers first.
   - Test: a stream asked for from a configured origin answers with `Access-Control-Allow-Origin`.
2. **The limit of streams per user was checked before an `await`.**
   - Streams asked for together all passed the check while each waited for its read of the last change.
   - The place is now taken before the read and given back when the stream does not open, or when it ends.
   - Test: two more than the limit, asked for at once, open the limit and answer `429` twice.
3. **`Authorization.mayRead` repeated the reader rule of `authorize`** (`apps/app-api/src/access/authorization.ts`).
   - Both now use one function, `readable`: a grant, or a template's model.
   - A change to who may read a model therefore holds for the routes and for the rechecks of open streams alike.
   - The authorization tests pass unchanged.
4. **The web's tests wrote the fake EventSource twice.** `apps/web/test/fakeEventSource.ts` is now the one fake of `modelEvents.test.ts` and `liveUpdates.test.tsx`. It also sends data that is not JSON, so the test of such a message no longer reaches into private fields.
5. **No workbench test of a refused stream.** `liveUpdates.test.tsx` now checks:
   - a stream that ends refused (`CLOSED`) reads the model again, not the tree;
   - the web tries a new stream after `FIRST_RETRY_MS`;
   - no try follows once the workbench has closed.

## Refuted

- **"`templates.update` is not announced":** a template's name and description are `dcterms:title` and `dcterms:description` of the template mark, not the model's name. No workbench shows them, and the web opens no template as a model.
- **"A refused stream reads the model, the access, and the list again at every retry":** only the reads on the screen run, which is the model's details, at most once per retry (5 s, doubling to 60 s). That read is what shows an ended session or grant.
- **"A `hello` during the tab's own unanswered edit reads everything":** this happens only on a reconnection during an edit. The extra read is correct and rare.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests.
- `apps/app-api/test/model-events.test.ts`, `authorization.test.ts`, `cors.test.ts`, and the web's `modelEvents.test.ts`, `liveUpdates.test.tsx`, and `readOnly.test.tsx` pass, with the new tests.
- Not run again: the smoke suite, the GUI tests, and `pnpm measure:drag` on the smoke stack.
  - The fixes change the stream's headers, the count behind its limit, and the shared reader rule. A stream of the web (same origin, no CORS) answers as before.
  - The previous commit ran all three with HealthyData `main` at `6435479`: 151 of 151 steps, 126 of 126 flows.

## Known limitations and follow-up

As in `commit-summary-live-updates.md`.
