# Commit summary: the review fixes of an edit right after an operation that carries no expected version (#365)

## Scope

The fixes of the review of pull request #441 (issue #365). The review left 13 findings after the refutation (5 P2, 8 P3); one more candidate was refuted as a duplicate of another (the contract test's guard, from the documents' angle). All 13 are handled here; none stays. Issue #365's scope was widened by the review (the contract's `previous`, the app-api's answers, the round trip's check, the three types that carry an `expected`, and the change kind below), so the pull request does what its issue says.

## The findings and what changed

- **A gesture on the view before an own turn or reconnect was moved on over it** (P2). A bendpoint drag of a connection, built on the scene before the view's read after an own Invert Connection Direction, was moved on over the turn and stored against the swapped ends; a reconnect named its end by the side that the turn swapped. The engine shows neither a turn nor a reconnect before that read. A new change kind, `drawing` (`packages/editing/src/own-versions.ts`), is what an own change altered of how a view draws an object that the view shows only after it reads the view again: `invertRelationships` and `reconnect` answer it for the objects they take along, and `reconnect` makes it of the reconnected connection too. `setBounds`, `reparentComponents`, `reorderComponents`, `setBendpoints`, and `reconnect` are not moved on over it (`notOver`); they keep `fields` as their own change, so a gesture after an own drag, which the engine shows at once, is still moved on (as one after Order ▸, Align, Match Size, Default Size, Reset Image Aspect Ratio, Delete from View (keep children), or Delete Bendpoints is, which the engine shows only after the read: see the follow-up), and so is an edit that depends on nothing that the view shows (a format, a label expression, a name, a delete). ADR-0014 records the decision.
- **A gesture on the view before an own import was moved on over what the import changed** (P3): `drawing` is in what an import changes (`EVERYTHING`), so a drag of a component that the import moved or nested keeps its version.
- **`changedObjects` hashed every object of the model twice for every import** (P3): it now computes the versions only of the objects that a deleted or inserted triple of the difference belongs to (`ownersOf`), from their triples alone, found once per subject; the difference is computed once for the change and the answer. On a model of 10,000 actors with a property each (120,066 triples), one name changed: about 0.8 s before, 0.08 s now; with 40,000 actors (480,066 triples) about 3.3 s and 0.29 s, below the cost of the difference itself. `apps/app-api/test/changed-objects.test.ts` holds it to the versions of every object of the model for random changes of the triples (deleted, changed, stored twice, added, of new objects too).
- **No test held that an answered object is followed only from the version that the own edits led to** (P2): a unit test records an own rename (v0 to v1) and then a change of keys that answers the actor from vX (someone else's change); an edit built on v0 goes to v1 only, one built on vX to v2.
- **No test held how a compound merges `previous`** (P2): a contract test runs a compound of two changes of keys that change the actor and the role twice, and a compound of a rename that expects the actor and a change of keys that changes it again; each answer is held to the versions before and after (`unansweredChanges`) and to the client's following (`unfollowedChanges`).
- **The guard held the table to what a type changes only for the types with a run** (P2): the round trip now records the answer of every operation that is not an inverse as the client records its own edit, and fails when an object that the operation changed is not followed (`unfollowedChanges` in `apps/app-api/test/operations-app.ts`). The round trip gains a reconnect of a triggering's connection that three views show and a specialization given to a node before it is deleted, so that the reconnect and the deleted specialization change objects beyond those they expect there too. The comments of the table and of both tests, and `docs/testing.md`, say what each holds: what its runs change.
- **The round trip did not check the restore, the imports, and their inverses** (P3): they run through the same check now (an inverse without the following, as the client forgets after an undo or a redo), and its import takes the model's settings (`updateAll`), so the model's entry in an import's answer is held; the contract run of `importModel` takes them too, with another purpose and the group moved in its view. The first summary's claims about the round trip are corrected there.
- **No test held that an import keeps the appearance defaults from an edit built on the read** (P3): the unit test of the model's settings after an import has a `setAppearanceDefaults` beside `setArmSettings`.
- **The first summary said that an import's answer stays smaller than its request** (P3): its inverse holds the whole model from before the import; corrected there.
- **The pull request did more than the issue named** (P2): resolved by widening the issue's scope and acceptance criteria.
- **The texts named a reconnect's connections "in other views" only** (P3): ADR-0014, the table's comment, the comment in `buildReconnect`, the contract test's comment, and the first summary name the relationship's other connections in the same view and in others; the contract's description of `previous` names the inverse of an import (`replaceModel`), and the app-api client and its OpenAPI document are generated again.
- **`NO_OBJECT_VERSIONS` said such a type changes nothing that exists** (P3): it also covers a type whose answer the client never records, as it sends it only as an inverse (`replaceModel`), and the table's comment on `replaceModel` says so.
- **The new text of `docs/testing.md` grew an over-long paragraph** (P3): that paragraph is back to its length on `main`, and the text is a paragraph of its own within the length.

Nothing was ported from Archi.

## Tests

Mutations, each restored afterwards (the editing package's `own-versions.test.ts`, 111 tests, and the app-api's `own-versions.test.ts` with `round-trip.test.ts`, 174):

- `answered` taken from `reconnect`, `deleteProfile`, or `invertRelationships`, and the type taken from the contract test's runs: the round trip fails for each, besides the unit tests.
- A compound that keeps the last `previous`, or drops it: the compound test fails.
- The chain check in `OwnVersions.replace` replaced by `true`: the unit test of the answered object fails.
- `appearanceDefaults` taken from `EVERYTHING`: the unit test of the model's settings fails.
- `notOver` taken from `setBendpoints` or `setBounds`, `drawing` taken from `EVERYTHING`, or `invertRelationships` answering `other`: the unit tests and the app-api's test of the gesture after a turn or an import (`409`) fail.
- In `changedObjects`, the inserted triples left out, or the subjects taken without their owners: `changed-objects.test.ts` fails.
- `reconnect` with `other` as its own change passes: `OwnVersions.record` adds what an operation answers to the objects it expects, so the reconnected connection gets `drawing` either way; the table names it to say so.

## Validation

- `packages/editing`: 358 of 358 tests in 16 files.
- `apps/app-api`: `own-versions.test.ts`, `round-trip.test.ts`, `changed-objects.test.ts`, `versions.test.ts`, and the operations' tests that the answers touch (`import-into-model`, `csv-routes`, `compound`, `property-key-operations`, `profile-operations`, `connection-operations`, `operations`, `model-connections`): 262 of 262 in 12 files.
- The type checks of `packages/editing` and `apps/app-api`; `eslint` and `prettier --check` on the changed files; `pnpm generate:check`; `node scripts/check-docs.mjs`: clean.
- `pnpm check`: passed (unit tests 5360 passed, 2 skipped, in 367 files; 24 passed in 7 files).
- No stack test in this round: the smoke suite and the whole GUI suite run in the pull request's CI, with HealthyData at its current `main`. The first commit's smoke run used HealthyData `7befee5`.

## Known limitations and follow-up

- A gesture made on the scene after an own turn, reconnect, or import, before the view's read, now meets the conflict and the view is read again, also for the reconnected connection itself, which `main` moved on. A gesture made after Order ▸, Align, Match Width, Height, or Size, Default Size, Reset Image Aspect Ratio, Delete from View (keep children), or Delete Bendpoints, which the engine shows only after the read too, is moved on over it as on `main` and may undo it, as the table decides by type (ADR-0014). Issue #448 is to make the engine show all of these edits at once, so that such a gesture neither undoes them nor meets a conflict.
- The round trip and the contract runs hold what their operations change: a type that changes objects beyond those it expects only in a case that no run makes is held by the review.
