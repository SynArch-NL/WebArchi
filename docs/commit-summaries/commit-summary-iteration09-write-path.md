# Commit summary: iteration 9, the write path and ADR-0014

## Scope

Workset 2 of iteration 9 (the model edits API), on the branch `iteration09`.

- **The write path:** the app-api can change triples through HealthyData's transaction, with a dry run and the mutation token.
- **ADR-0014:** the operations API, decided with the user on 2026-10-11.
- **No route yet.** The operations route follows in workset 4.

## ADR-0014

**One route** for all operations, `POST /api/models/:modelId/operations`:

- a closed union of operation types, each with its own schema;
- a dry run;
- `compound` for a selection of several objects.

**Versions per object**, as the user decided:

- a version is the hash of the triple IDs of the object's own subject and of what it owns;
- 409 `ConflictingChange` only when an object that the operation changes has another version than the one the client read.

**The last change per model**, as the user decided:

- `mdl:lastChangedBy`, `mdl:lastChangedAt`, and `mdl:lastOperation`, replaced by every edit;
- since every edit touches the model resource, two edits of one model that commit at the same moment collide. The app-api builds the change again and retries it.

**Undo:**

- every operation answers its inverse;
- created objects take the Archi ID that the client gives, so a redo creates the same object.

**Errors:** 400 with a reason code, 404, 409 `ConflictingChange` and `ObjectExists`, 503 `WritesDisabled`, `ValidationTimeout` and `StorageUnavailable`, and 507 `DatasetFull`.

**The demo model** is installed only when it is missing.

## Main changes

**`apps/app-api/src/healthydata/client.ts`:**

- `StoredTriple.id`: HealthyData's triple ID, which every read now keeps, so that a transaction can delete by it.
- `dryRun(change)` and `commit(change, stateHash)` over `POST /triples/transaction`.
  - They send the mutation token as `x-triple-mutation-token`, and use the write timeout, since they validate.
  - Without a token they fail with `MutationTokenMissing` and call nothing.
  - A dry run reports HealthyData's violations.
- The documentation of `SearchOptions` named pages of 100, from before the pages of 1000; it now names `MAX_PAGE_SIZE`.

**`apps/app-api/src/models/model-store.ts`:**

- `change(build)`:
  - runs a dry run, then the commit with its hash;
  - refuses a change that breaks the shapes with `ValidationFailed` and its violations, without writing;
  - on a 409 builds the change again from a new read and tries it again, up to `CHANGE_ATTEMPTS` (3) times, then answers `ConflictingChange`.
- `check(change)` validates a change without writing it.
- New codes `ConflictingChange` (HealthyData's 409) and `WritesDisabled` (no token, or HealthyData's 403).
  - Before, both became `StorageUnavailable`.
  - The import, which writes in a batch, cannot meet either, and maps them to 503.

**Configuration:**

- `HEALTHYDATA_MUTATION_TOKEN` in `config.ts`, without a default. `server.ts` passes it, with the write timeout, to the client.
- **The compose files** give the app-api its stack's token:
  - in the smoke stack, the fixed test token that `AGENTS.md` allows there;
  - in the preview, the generated `WEBARCHI_MUTATION_TOKEN`.

**`@webarchi/healthydata-client`:**

- exports `toViolations`, which maps HealthyData's violations of a dry run as those of an error;
- the semantic installation now reports the violations of a replacement the shapes refuse. Before, it threw without them.

**Tests:**

- **`apps/app-api/test/memory-healthydata.ts`**, the HTTP-level fake of HealthyData:
  - it answers `POST /triples/transaction` as HealthyData does: the token (403), the hash of the touched subject graphs, the dry run, 409 for a stale hash or a triple that is gone, 400 for a commit without a hash, inserts that keep an existing triple, and optional violations;
  - hooks let a test write as another client between the dry run and the commit;
  - it pages by 1000, as HealthyData does since `1faecc6`. It still capped pages at 100, a comparable path that the change to pages of 1000 missed. The reader tests hold with it, because their call bounds are maxima.
- **`apps/app-api/test/fake-healthydata.ts`:** IDs for its triples, and a simple transaction.
- **`apps/app-api/test/healthydata-client.test.ts`:**
  - reads with IDs;
  - a dry run and commit;
  - the header and the hash sent only with the commit;
  - violations of a dry run;
  - 409 after another write and for a triple that is gone;
  - no call without a token;
  - 403 for a wrong token.
- **`apps/app-api/test/model-store.test.ts`:**
  - a change written after its dry run;
  - a retry after a collision;
  - `ConflictingChange` after three collisions;
  - `ValidationFailed` with violations and nothing written;
  - `check`;
  - `WritesDisabled` without a token and with a refused one.
- **`apps/app-api/test/config.test.ts`:** the token.
- **`packages/semantic-install/test/healthydata.test.ts`:** the violations of a refused replacement.

**Documentation:**

- `docs/adr/0014-operations-api.md` (new) and the ADR index;
- the development agreements on `POST /triples/transaction`;
- `docs/testing.md`: the app-api's variables, which missed five. The mutation token is among them; `pnpm dev` writes only when it is given in the environment.

## Validation

- **`pnpm check`:** passed with 1025 tests. A first run failed lint on two lines (a needless `String()` around the triple ID, and an `any` from `expect.any` in a test), fixed before the commit.
- **Tests of the app-api and its packages:** 276 passed. In one earlier run, the suite of the read routes failed as a whole under load, and passed alone and in the next full run.
- **Integration smoke:** 45/45 steps on a smoke stack rebuilt from clean, whose app-api now has the token. No route writes yet, so the suite is unchanged.
- **Preview:** updated with `pnpm stack:preview:update`, because its compose file changed; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`, on which the smoke suite ran again (45/45) and the preview runs. During this workset, `main` moved on from `1faecc6` with pull requests #26 (its documentation in English), #27 (its own CI on GitHub Actions), and #28 (decorator metadata in its tests, so that DTO validation runs there too). None changes the API; only a comment changed in its code, and the contract step of the smoke suite passed.

## Known limitations and follow-up

- **The versions, the last change, and the operations route** follow in workset 4, on the partial mapping of workset 3.
- **The demo model** is still restored by every update until workset 5.
