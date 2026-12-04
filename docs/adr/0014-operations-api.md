# 0014. The operations API: one route, versions per object, the last change per model, and undo by inverse operations

- Status: Accepted (by the user on 2026-10-11: the granularity of conflicts, the last change per model, the demo model, and the scope of iteration 9; the shape of the route follows from them)
- Date: 2026-10-11
- Decides: the model edits API of iteration 9 (development plan, phase C)
- Builds on:
  - [ADR-0003](0003-relationship-rules-as-data.md) (rules enforced in the app-api);
  - [ADR-0007](0007-rdf-mapping-of-models.md) (the mapping);
  - [ADR-0009](0009-current-state-with-provenance.md) (the current state with its last change);
  - [ADR-0010](0010-models-per-dataset.md) (models per dataset);
  - [ADR-0011](0011-read-models-over-healthydata.md) (the read models).
- Extended by: [ADR-0015](0015-access-to-healthydata.md), which maps a refused client credential or scope on a write to `WritesDisabled` as well (2026-10-20)

## Context

Iteration 9 makes every edit at model level a process action: atomic, validated, with provenance and conflict detection, and with the data for its undo. Iteration 10 builds the editing GUI on it, with a command stack and selections of several objects.

What HealthyData offers (`POST /triples/transaction`, `main` `1faecc6`):

- **Atomic changes:** deletes by triple ID and inserts in one transaction, validated by SHACL before the commit.
- **A dry run** that writes nothing and answers a hash of the touched subject graphs: every triple whose subject the change deletes from or inserts to.
- **The commit** sends that hash back.
  - A stale hash, or a triple to delete that is gone, gives 409.
  - The hash protects the time between the dry run and the commit, which are both the app-api's. It does not cover the references to a touched subject from other subjects.
- **All validated writes run one at a time,** under one lock.

The app-api has no write path yet. Its read models answer nothing a client could send back as the state it saw.

## Options

For the route:

1. **Resource routes per kind of object:**
   - `POST /api/models/:modelId/concepts`, `PATCH …/concepts/:id`, `DELETE …/concepts/:id`;
   - the same for folders, views, and properties.
2. **One route for operations,** with a closed set of operation types, each with its own schema.

For conflicts, which the user decided:

1. **Per object:** an edit conflicts only with a change of an object it changes.
2. **Per model:** every change of the model conflicts with every edit that read it before.

## Decision

**One route for operations, option 2:**

- **The request:** `POST /api/models/:modelId/operations` with `{ operation, dryRun? }`.
  - `operation` is one of a closed union discriminated by `type`. Every type has its own schema in the OpenAPI contract and names the Archi command it follows.
  - The type `compound` holds several operations, applied as one transaction, all or nothing. It serves a selection of several objects, as Archi's `CompoundCommand` does.
  - Each operation of a compound is built against the state that the ones before it leave: the app-api reads through the pending change of the compound, so that a new folder and a move into it, or two creates in one folder, work in one compound. The inverse is the compound of the inverses in reverse order, and the model's last change names the compound (iteration 9, workset 14).
- **A dry run** (`dryRun: true`):
  - it computes what the operation would change, for a delete its impact;
  - HealthyData's dry run validates the result;
  - nothing is written;
  - it is a POST because it computes (`AGENTS.md`).
- **The answer:**
  - the new versions of the objects the operation changed;
  - its inverse operation;
  - the last change of the model.
- **Why one route rather than resource routes:**
  - an undo is just another operation;
  - a selection of several objects is one transaction;
  - the command stack of iteration 10 handles one shape.

**Versions per object, option 1 (the user, 2026-10-11):**

- **Every read model of a concept, folder, view, and the model answers a `version`.**
  - It is an opaque string: the hash of the stored triples of the object's own resource and of the resources it owns without an Archi ID, such as its properties, features, and bendpoints, and for the model its metadata.
  - Only the triples of the mapping count. The import provenance and the last change of the model do not change its version.
  - The hash is over the content of the triples, not their HealthyData IDs. An operation therefore knows the new version from what it wrote, without reading again. An object whose content returns to an earlier state, such as after an undo, gets its earlier version back; no edit of it is lost.
  - Contained objects with their own Archi ID, such as the concepts of a folder or the components of a view, have their own version.
  - The read models that carry an object's details answer its version: the model, a folder, a concept, and a view. A node of a folder's listing has none, because the listing does not read its properties; the client takes the version from the object's details. The view read model also answers the version of every diagram component of the view, by its ID, and the versions route answers components as it answers folders, concepts, and views (iteration 11, 2026-10-13): a component is an operation target of its own, and a drag in a view needs no read before it starts.
- **An operation names the versions it expects** (`expected`) of the objects it changes. If one differs from the stored version, the answer is 409 `ConflictingChange`, with each object, the version expected, and the current one.
- **An object that an operation only reads, or appends to, is not versioned by the client,** such as the folder that receives a new element. A concurrent change of it is no conflict for the user.

**The last change per model (the user, 2026-10-11):**

- **Three predicates on the model resource:**
  - `mdl:lastChangedBy`: the actor, `<base>actor/local` until decision H;
  - `mdl:lastChangedAt`: an `xsd:dateTime`;
  - `mdl:lastOperation`: the operation type.

  The same transaction as the edit replaces them, as ADR-0009 decided, without history. They are generated with the `mdl:` vocabulary.
- **Every edit touches the model resource,** so two edits of one model that commit at the same moment collide in HealthyData's hash. The app-api then reads again and repeats the operation, up to three times, and checks the client's versions each time.
  - Only a conflict on the client's own versions reaches the client.
  - The repetition also keeps positions unique when two edits append to one folder.
- **A read model of several calls** reads the model's last change before and after. When it changed in between, the read is repeated once (ADR-0011).

**Writing the change:**

- An operation reads the stored triples of the resources it changes, with their IDs, and changes them as objects.
- It writes the changed objects with `objectsToTriples` of `model-rdf`, which maps a part of a model as `modelToTriples` maps a whole one.
- `tripleChange` turns the difference into the deletes and inserts of one transaction. A triple that stays keeps its ID, so the version of an object changes only with what changed.
- **Objects without an Archi ID,** such as properties, get the IRI of their position when their owner is written: `<owner>/property/<position>`. ADR-0007 already treats that index as no identity. A move therefore renumbers the properties it moves.

**Undo by inverse operations:**

- **The answer carries the inverse.** Applied after the operation, the inverse restores the state before it, and it expects the versions the operation produced.
- **Created objects take the Archi ID that the client gives** (`createArchiId` in `core`).
  - A redo therefore creates the same object again, as Archi's commands keep their instance.
  - An ID already in use is 409 `ObjectExists`.
- **The inverse of a delete restores the deleted objects,** at their containers and positions. Its form is decided with the delete (iteration 9, workset 11).
- **An inverse puts back what was stored, not what a new edit may give** (iteration 15). An imported model may hold values that the rules of a new object refuse, such as an image in another format, the same image bytes under two paths, or a specialization with a blank name or without a concept type. The inverses of `deleteImage`, `deleteProfile`, and `setProfile` therefore set `restore`, which skips those rules; the versions are still expected.
- **No edit is stored without an inverse that the answer can carry.** An operation checks its inverse against the operations contract before it writes anything; one that does not fit, because a stored value is beyond what the contract takes, is 500 `StoredModelInvalid` and changes nothing (iteration 15).

**Errors** (development agreements §7), in the app-api's error shape:

| Status | When | Codes |
| --- | --- | --- |
| 400 | an operation breaks a rule that the app-api checks | a reason code per rule, such as `InvalidRelationship`, `WrongFolder`, or `IntoOwnSubtree` |
| 400 | the request does not fit the contract, an array beyond its `maxItems` among it | `InvalidRequest` |
| 400 | the objects of an operation nest deeper than a model file may (below, issue #294) | `InvalidObject` |
| 400 | the shapes refuse the result, with HealthyData's violations: a defect, or a change through another client | `ValidationFailed` |
| 404 | the model or an object does not exist | `ModelNotFound`, `ObjectNotFound` |
| 409 | a changed version | `ConflictingChange` |
| 409 | an Archi ID in use | `ObjectExists` |
| 400 | importModel: the file is no model, or Archi's importer or model checker refuses the result | `InvalidFile`, `ImportConflict`, `ModelCheckFailed` |
| 503 | HealthyData refused the write: no or a refused client credential (401), or a missing scope (403) ([ADR-0015](0015-access-to-healthydata.md)) | `WritesDisabled` |
| 503 | the validation did not finish in time | `ValidationTimeout` |
| 503 | generateView: the layout of the view did not finish within its budget (below, issue #294) | `LayoutTimeout` |
| 503 | HealthyData failed otherwise | `StorageUnavailable` |
| 507 | the dataset is full | `DatasetFull` |

**The limits of an operation** (issue #294, 2026-12-04). Until then ten arrays of the contract took any number of items, the editor read the objects of an operation all at once, the objects that an operation carries nested as deep as the body allowed, and Generate View laid its view out on the thread that serves every request.

- **Every array of a request has a `maxItems`.** A unit test over the contracts of all routes fails for one without (`apps/app-api/test/request-limits.test.ts`). An array whose size follows a selection or the model takes at most 100,000 items (`MAX_OPERATION_ITEMS`): the objects that an operation names, the objects that an inverse puts back, the properties of an object. The number is more than a model holds of anything within the capacity budget ([ADR-0010](0010-models-per-dataset.md)), because an inverse carries what the model held, not what the client selected: the restore of a deleted folder holds every relationship and diagram component that the delete took along, and an edit whose inverse did not fit the contract would be refused (above). A smaller number for the arrays of a selection, such as the 10,000 components of a copy, would therefore refuse edits of a large model. The smaller limits that were there stay: 1,000 operations in a compound, 1,000 bendpoints of a connection, 10,000 components of a snapshot.
- **The reads of one edit share 12 permits** (`CALLS_AT_ONCE`, as the calls of one read do, [ADR-0011](0011-read-models-over-healthydata.md)). An operation over many objects reads each of them and starts those reads together; the permits hold them to 12 HealthyData calls at a time, where a delete of the 65 components of a view had 66 calls open at once. A read that still waits when its edit has answered, as after the refusal of one object among thousands, is not started.
- **What an operation over many objects costs**, measured through the route over HealthyData in memory on the development machine: a move that names 100,000 objects that the model lacks is refused after 2 s, in which the app-api prepares their reads (20 µs per object) and makes 24 calls; one that names 10,000 after 0.2 s; one above the limit after 0.1 s, by the contract. An operation over objects that exist reads each of them, in a few calls per object, 12 at a time. Reading the objects of an operation in sets, one search per chunk as the read models do, would take that cost away; it is not part of this decision.
- **The objects of an operation nest at most 256 levels deep**, the limit of a model file (`MAX_XML_DEPTH`, [ADR-0007](0007-rdf-mapping-of-models.md)), below the few objects of the operation itself (a compound, the operation, a restored object or a snapshot). A restore or a paste whose objects nested some thousands deep, a few hundred kilobytes of JSON, overflowed the stack of the walks over the model and answered 500; it now answers `400` `InvalidObject` before anything is read. The limit is on one operation: the nesting that many operations build up in a stored model is not checked.
- **Generate View lays out in a worker thread, within 5 s** (`LAYOUT_BUDGET_MS`). ELK's layered layout blocks its thread for as long as it takes, and its cost follows the shape of the graph more than its size, so no number of objects bounds it. Measured with the real layout (`layeredLayout`) on generated graphs of objects of 120 by 55, on the development machine:

  | Graph | Objects | Relationships | Time |
  | --- | --- | --- | --- |
  | one object with all others around it | 1,000 | 999 | 0.5 s |
  | relationships between objects at random | 500 | 1,000 | 0.8 s |
  | the same | 1,000 | 1,000 | 0.5 s |
  | the same | 1,000 | 2,000 | 4.7 s |
  | the same | 500 | 2,000 | 5.3 to 6.0 s |
  | two halves, every relationship from one to the other | 1,000 | 1,000 | 2.4 s |
  | a chain, with as many relationships again that reach far along it | 100 | 300 | 2.2 s |
  | the same | 200 | 400 | 5.5 s |
  | the same | 500 | 1,000 | 39 s |

  A bound on the size that keeps the last shape within a second would refuse most views that lay out in well under one; a bound that allows those lets the last shape run for most of a minute. So the bound is time. The layout runs in a worker thread (`layout-worker.ts`), started at the first layout (0.2 s) and kept; the thread of the requests goes on meanwhile (the longest gap of its timers during a stopped layout: 13 ms). One layout runs at a time, so that layouts take one processor at most. A layout has 5 s from the moment it is asked for, the wait for the one before it included; one that takes longer is stopped with its worker, the next layout starts a new worker, and the operation answers `503` `LayoutTimeout`, as a validation that did not finish in time, with the number of objects and connections that the view would hold. Nothing is written. A dry run, a commit, and each repetition after a collision lay out again, each within the budget. Five seconds are enough for a thousand objects with two thousand relationships at random, as measured.

**The mutation token** (superseded): the app-api read `HEALTHYDATA_MUTATION_TOKEN` from its server configuration, and without it operations answered 503 `WritesDisabled`. Since HealthyData's phase 1 (W4 of the HealthyData authentication plan, 2026-10-21) the stacks no longer set it, and since HealthyData removed the token (its pull request #35) the app-api no longer reads it: its client credential authorises edits, and HealthyData's `401` or `403` on a write answers `WritesDisabled` ([ADR-0015](0015-access-to-healthydata.md)).

**An import into a model and its inverse work on the whole model** (iteration 17). `importModel` imports an `.archimate` file into the model as Archi's model importer does, and `replaceModel` sets the whole content of the model, as the inverse of the import and of itself. Both read the model whole, as the export does, compute the next model in memory, check it with Archi's model checker (400 `ModelCheckFailed`, with the problems), and write the difference of the triples of the mapping. `replaceModel` expects the version of the whole content, a hash of all those triples, so that an undo meets every change that another session made in between (409 `ConflictingChange`); an import itself is built again from a new read when another write collides with it, as every operation is. `importCsv` imports Archi's CSV files (their texts) the same way, with Archi's CSV importer and the relationship rules installed in OneDB. The route `POST /api/models/:modelId/import` takes the file as `application/octet-stream` and applies `importModel`; its answer carries Archi's status log (`importLog`). A file that is no model answers 400 `InvalidFile`, and what Archi's importer refuses 400 `ImportConflict`, both with the problems.

**The demo model is installed only when it is missing** (the user, 2026-10-11), so edits to it are kept. Switching the install profile to `empty` and back to `demo` restores it.

## Consequences

- **The command stack of iteration 10** keeps one entry per operation, with the inverse from the answer. Undo and redo are new operations, as ADR-0009 and the development agreements foresee.
- **Edits of one model commit one after another.** HealthyData already runs all validated writes one at a time, so this costs nothing but a repetition when two edits collide.
- **The read models gain a `version` per object, and one call** for the check of the last change.
- **The web gets the operations from the generated app-api client.** It sends operations and never triples (`AGENTS.md`).
