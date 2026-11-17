# Commit summary: an open model shows other users' changes as they happen

Closes #145.

## Scope

When two users have the same model open, a change by one now reaches the other's workbench within a moment, without a reload or a return to the window. The app-api tells the event stream of every open model of each committed change. The web reads again what the change can have changed, the same way it does after its own edit. This is the change notification of iteration 21, taken first. Who else is working, conflicts resolved in the UI, model history, and the library's list of models are not part of it ([#100](https://github.com/SynArch-NL/WebArchi/issues/100)). The decisions are in [ADR-0019](../adr/0019-model-event-streams.md).

## Main changes

- **The changes in the app-api's memory** (`apps/app-api/src/models/changes.ts`):
  - `createModelChanges` lets listeners subscribe per model IRI. A listener that fails does not stop the others.
  - Three places publish after the commit:
    - the model editor: `change`, with the last change and the types of the operation's parts, for every operation that changed something (imports into a model included); `deleted` for a model's deletion;
    - the grant store: `access`, with the user, for a grant given, changed, or taken away;
    - the template service: `deleted` for the deletion of a template's model.
  - A dry run, an operation that changes nothing, and a refused write publish nothing.
  - The stream of the tab that made a write comes from `x-webarchi-stream`, kept per request through AsyncLocalStorage, as the actor is (`withChangeOrigin` in the `onRequest` hook). A value that is no stream ID names none.
- **The stream** (`apps/app-api/src/routes/model-events.ts`): `GET /api/models/:modelId/events`, declared `{ model: 'reader' }`, as Server-Sent Events.
  - `hello` comes first, with the stream's ID (128 random bits) and the model's last change. It is read in one HealthyData call (`ModelReader.lastChange`).
  - `change` comes for another tab's operation, never for the tab's own.
  - `access` comes when the caller's grant changed. The caller may still read the model is checked at once then, and every 60 s otherwise: the session's expiry, the user's state and credential version (`Authentication.holds`), and the grant or the template rule (`Authorization.mayRead`). A failed or impossible check sends `access` and ends the stream.
  - `deleted` comes with the model's deletion and ends the stream.
  - A comment line comes every 25 s. The headers are `X-Accel-Buffering: no` and `Cache-Control: no-store, no-transform`, with `retry: 3000`.
  - At most 32 streams per user (`429 TooManyStreams`).
  - Every stream ends when the app-api stops (`preClose`), so that it can stop.
  - The contract types every message (`ModelEventMessage`), and the generated client exports it, with `LastChange`.
  - CORS lets another shell send `x-webarchi-stream`.
- **The web** (`apps/web/src/api/modelEvents.ts`, `apps/web/src/editing/EditingContext.tsx`):
  - `followModel` keeps the stream of the open model.
    - A message goes to its handler.
    - The browser restores a lost connection.
    - A refusal reads the model again, so that a session or a grant that ended shows as on any read. The web then tries again after 5 s, doubling to 60 s.
    - A middleware of the app-api client sends the stream's ID with every write of the tab to that model.
  - The editing provider follows the model while its workbench is open:
    - `change` puts the last change into the model's details without a read, and marks stale what `readsChangedByTypes` names for the operation's types;
    - `access` marks the model, the grants, and the list of models stale;
    - `deleted` reads everything again, so the workbench's way out for lost access sends the user to the library, which now says "<model> was deleted." (`lostAccess.ts`);
    - a `hello` with another last change than the one read reads everything again; a `hello` after a reconnection or a refusal reads the access again.
  - Stale reads wait while the user's own edits or gestures hold them, as after the user's own edit. Text fields keep what is being typed, as they did already.
- **`readsChangedByTypes`** (`packages/editing/src/reads-of.ts`): what another tab's operation can have changed, from the types of its parts.
  - It uses the table of the user's own edits.
  - A decision that depends on the target reads everything but the images.
  - Every view is read, as the view of the edit is not known.
  - An unknown type reads everything.
- **Tests**:
  - `apps/app-api/test/model-events.test.ts`, with the app listening, as a stream does not end by itself:
    - the changes in memory: per model, unsubscribing, and a failing listener;
    - what the writes announce: an operation with its origin, a header that is no stream ID, a compound as its parts, nothing for a dry run or an unchanged operation, the grants, and a template's deletion;
    - the stream's refusals (401, 403, 404);
    - `hello`, `change`, and the tab's own change left out;
    - the heartbeat;
    - a changed and a taken grant;
    - the end of a session within a recheck;
    - `deleted`;
    - the limit per user;
    - the end when the app-api stops.
  - `apps/web/test/modelEvents.test.ts`: the handlers, the header on the tab's writes to the model and on nothing else, the restored connection, the retries after a refusal, the end of a deleted model's stream, and `sameChange`.
  - `apps/web/test/liveUpdates.test.tsx`, the workbench with a fake EventSource:
    - a rename reads the tree, the model, and the open view;
    - a move reads the views alone and takes its last change without a read;
    - a `hello` with another last change reads everything;
    - a changed grant reads the model without the tree;
    - a deletion goes back to the library, saying so;
    - the stream closes with the workbench.
  - `packages/editing/test/reads-of.test.ts`: `readsChangedByTypes`.
  - Smoke:
    - `tests/integration/model-events-smoke.mjs` runs through the web's address, so that nginx is part of it. On a model of its own, it checks 401 and 403, then that the reader hears the editor's rename within 2 s while the editor's own stream does not. It then changes the grant, takes it away, and deletes the model.
    - The read smoke opens each model's stream inside its fingerprint window and compares `hello`'s last change with the model's.
    - The 401/403 matrix takes a stream's status and cancels its body.
  - `tests/gui/specs/acceptance.spec.ts` keeps its function with the stream:
    - The second session of the conflict flows has its stream refused (`context.route`), so that it still shows what it read and its edit meets the change, as a session does before its stream has told it.
    - `quietOf` no longer waits for the stream, which is under way as long as the model is open.
  - GUI, `tests/gui/specs/live-updates.spec.ts`. The admin and an editor in a browser context of their own have the same view open. The editor's rename in place, move, and a relationship created and deleted each show in the admin's workbench within 2 s. The admin's zoom, selection, and a name being typed stay. A model deleted by another session sends the admin to the library.
- **Documentation**:
  - ADR-0019 and its row in the ADR index;
  - the development plan, iteration 21: what is taken first;
  - `docs/testing.md`: the read smoke, the matrix, the new smoke row, and the GUI flow;
  - `infra/docker/README.md`: what a proxy in front of the web must do with the stream.

## Archi

Nothing ported. Archi is a desktop application with one user per model file. It has no notification of another user's changes.

## Validation

- `pnpm check`: generation, types, lint, format, dependency rules, 2,912 unit tests, and the performance tests.
- On the smoke stack, with HealthyData `main` at `6435479` (`pnpm healthydata:check`), in one session of the repository's stack lock from start to teardown:
  - `pnpm smoke:integration`: 151 of 151 steps. Among them are the streams of the read smoke inside the fingerprint's window, the 401/403 matrix with the new route, and the event streams through the web, where the reader heard the editor's rename 125 ms after it was sent.
  - `pnpm test:gui`: 126 of 126 flows, among them the two of `live-updates.spec.ts`.
  - `pnpm measure:drag`, against the numbers of phase C (`docs/measurements/performance-phase-c.md`), shows no regression for the user's own edits:
    - one read after a plain move, the view's, in 53 ms;
    - 1, 1, and 5 reads after five drags 80, 250, and 600 ms apart, with no jump and the right end;
    - settled 399 to 412 ms after the last release, against 377 to 397 ms then.
- A first run of the same session found:
  - the smoke helper dropping the anonymous marker of a `Headers` object, so the call went as the admin (403 instead of 401);
  - `quietOf` and the conflict flows of `acceptance.spec.ts`, which assumed a session that never hears of another's change;
  - a click in the new GUI flow on a figure that the zoom had moved out of sight.

  These are fixed, and the run above is the one after them.
- Not performed: a preview rollout. It follows once the pull request is ready, from the branch. The production installation is rolled out by its own procedure after the merge.

## Known limitations and follow-up

- A level changed or a user disabled reaches an open stream with the next check, at most 60 s later, as these are no change of a grant.
- Changes written outside the app-api, such as the semantic installation at a stack update, are not announced. The 60 s freshness and the `hello` after the app-api's restart cover them.
- After a lost connection, the web compares the last change (who, when to the millisecond, which operation). Two changes of the same type by the same user in the same millisecond look the same; a reconnection exactly between them misses the second until the next change, a return to the window, or a reload (`commit-summary-live-updates-codex-fixes.md`).
- The changes meet in the memory of one app-api process. A second process per stack would need a shared channel (ADR-0019).
- Another tab's change reads every open view, as the view of the edit is not known. Reading only the changed objects belongs with [#73](https://github.com/SynArch-NL/WebArchi/issues/73), and an unchanged read with conditional reads, [#77](https://github.com/SynArch-NL/WebArchi/issues/77).
- A proxy in front of a published web must pass `text/event-stream` unbuffered and uncompressed. The compression of [#72](https://github.com/SynArch-NL/WebArchi/issues/72) must leave it out.
- The rest of iteration 21 stays with its refinement ([#100](https://github.com/SynArch-NL/WebArchi/issues/100)).
