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
- Extended by: [ADR-0015](0015-access-to-healthydata.md), which maps a refused client credential or scope on a write to `WritesDisabled` as well (2026-10-20), and which keeps HealthyData's own text of a failure out of every answer (issue #308, 2026-12-04)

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
  - An ID that no object may have (white space, `.` or `..`, more than 200 characters) is 400 `InvalidObject`, asked once on the `mdl:archiId` that an operation adds ([ADR-0007](0007-rdf-mapping-of-models.md), "Which IDs an object may have", issue #326).
- **The inverse of a delete restores the deleted objects,** at their containers and positions. Its form is decided with the delete (iteration 9, workset 11).
- **An inverse puts back what was stored, not what a new edit may give** (iteration 15). An imported model may hold values that the rules of a new object refuse, such as an image in another format, the same image bytes under two paths, or a specialization with a blank name or without a concept type. The inverses of `deleteImage`, `deleteProfile`, and `setProfile` therefore set `restore`, which skips those rules; the versions are still expected. The same holds for the ID of an object (issue #326): a model stored before the rule on IDs may hold an object whose ID a new object cannot have, so a `restore`, an operation that sets `restore`, and `replaceModel` are not asked that rule, and the delete of such an object, or an import into its model, can be undone. The app-api keeps no record of what was deleted, so it takes a restore that a client wrote like the inverse of a delete; half of a surrogate pair is refused there as in every text ([ADR-0007](0007-rdf-mapping-of-models.md), "Which IDs an object may have", choice 4).
- **No edit is stored without an inverse that the answer can carry.** An operation checks its inverse against the operations contract before it writes anything; one that does not fit, because a stored value is beyond what the contract takes, is 500 `StoredModelInvalid` and changes nothing (iteration 15). One that is larger than an operation may be is 413 `RequestTooLarge` instead (issue #359, "The limits of an operation" below): it holds more items than an operation takes, which a model can hold when its dataset has a capacity budget far above the default, or a list longer than the contract takes for it, as the bendpoints of a connection that a model file brought can be, when every error that the contract finds in it is such a list. An inverse refused for any other value stays `StoredModelInvalid`, wherever in a list the value is and also beside a list that is too long. Editing fewer objects at once avoids it only where the inverse grows with the objects edited: an import into such a model, whose inverse carries the whole model, the undo of an import that made one, and the delete or edit of one object that alone holds too much are refused however they are made. So that a request cannot cause that 500, an operation takes no fewer items in a list than the lists of its inverse that it fills, or its builder keeps them from being short, by refusing such a request or by answering another inverse: a restore takes one target at least, as the delete that undoes it does, and a paste of which the view can take no top-level object, which would add nothing, is 400 `NotApplicable` (issue #361). A unit test holds every list of every operation against its inverse's (`apps/app-api/test/inverse-minimums.test.ts`).

**Errors** (development agreements §7), in the app-api's error shape:

| Status | When | Codes |
| --- | --- | --- |
| 400 | an operation breaks a rule that the app-api checks | a reason code per rule, such as `InvalidRelationship`, `WrongFolder`, or `IntoOwnSubtree` |
| 400 | the request does not fit the contract, an array beyond its `maxItems` among it | `InvalidRequest` |
| 400 | the objects of an operation nest deeper than a model file may (below, issue #294), their lists hold more items together than an operation takes, or an operation names a target twice (below, issue #359) | `InvalidObject` |
| 400 | an operation gives a new object an ID that no object may have; not asked of a `restore` or an operation that sets `restore` ([ADR-0007](0007-rdf-mapping-of-models.md), issue #326) | `InvalidObject` |
| 400 | the edit would leave an object deeper in the model's file than an object may lie, 252 levels (below, issue #360) | `NestingTooDeep` |
| 400 | the shapes refuse the result, with HealthyData's violations and the app-api's own message ([ADR-0015](0015-access-to-healthydata.md), issue #308): a defect, or a change through another client | `ValidationFailed` |
| 404 | the model or an object does not exist | `ModelNotFound`, `ObjectNotFound` |
| 409 | a changed version | `ConflictingChange` |
| 409 | an Archi ID in use | `ObjectExists` |
| 400 | importModel: the file is no model, or Archi's importer or model checker refuses the result | `InvalidFile`, `ImportConflict`, `ModelCheckFailed` |
| 413 | HealthyData refuses the change as larger than it takes in one request; or the inverse of the edit would be larger than an operation may be: more items than an operation takes, or a list longer than the contract takes for it and nothing else that the contract refuses (below, issue #359) | `RequestTooLarge` |
| 503 | HealthyData refused the write: no or a refused client credential (401), or a missing scope (403) ([ADR-0015](0015-access-to-healthydata.md)) | `WritesDisabled` |
| 503 | the validation did not finish in time | `ValidationTimeout` |
| 503 | generateView: the layout of the view did not finish within its budget of time (below, issue #294) | `LayoutTimeout` |
| 503 | generateView: the layout of the view took more memory than it may (below, issue #294) | `LayoutOutOfMemory` |
| 503 | generateView: the graph of the view is too deep for the stack of its layout (below, issue #294) | `LayoutTooDeep` |
| 503 | generateView: the layout of the view was not begun in time, behind other layouts (below, issue #294) | `LayoutBusy` |
| 503 | HealthyData failed otherwise; the message is fixed and what HealthyData said is in the log, as for `WritesDisabled` and `StorageRejected` ([ADR-0015](0015-access-to-healthydata.md), issue #308) | `StorageUnavailable` |
| 507 | the dataset is full | `DatasetFull` |

**The limits of an operation** (issue #294, 2026-12-04). Until then ten arrays of the contract took any number of items, the editor read the objects of an operation all at once, the objects that an operation carries nested as deep as the body allowed, and Generate View laid its view out on the thread that serves every request.

- **Every array that the contract describes has a `maxItems`, and every record a `maxProperties`.** A unit test over the contracts of all routes fails for one without, and for an object declared open to any key (`additionalProperties: true`) other than the objects of the model that an operation carries (`apps/app-api/test/request-limits.test.ts`). The objects of the operations do not close their keys either (they have no `additionalProperties: false`), so a request may hold keys that the contract does not name: the editor refuses an array or an object of more than 100,000 items or keys under such a key too, and their total is bounded by the size of the body, as everything the editor walks before it reads is. An array whose size follows a selection or the model takes at most 100,000 items (`MAX_OPERATION_ITEMS`): the objects that an operation names, the objects that an inverse puts back, the properties of an object; a record of places by Archi ID (`targetPositions`, `positions`) takes as many keys, and a record of the appearance defaults by class 1,000 (issue #359). The number is more than a model holds of anything within the default capacity budget of 200,000 triples ([ADR-0010](0010-models-per-dataset.md)), because an inverse carries what the model held, not what the client selected: the restore of a deleted folder holds every relationship and diagram component that the delete took along, and an edit whose inverse did not fit the contract would be refused (above). A smaller number for the arrays of a selection, such as the 10,000 components of a copy, would therefore refuse edits of a large model. The smaller limits that were there stay: 1,000 operations in a compound, 1,000 bendpoints of a connection, 10,000 components of a snapshot.

  Two bounds follow from it (issue #359, 2026-12-05):
  - **The items inside the objects that an operation carries count together.** The objects of a restore, a paste, an `addComponents`, and a `replaceModel` are open objects (`ModelObjectJson`): the contract does not describe their `children`, `properties`, `sourceConnections`, or `bendpoints`. The editor counts the items of every list inside them, at any depth and over all of them, before it reads anything, and refuses more than 100,000 with `400` `InvalidObject` (`apps/app-api/src/models/operation-size.ts`). Within the default budget a model holds fewer: an item inside an object of the model takes three triples at least (a bendpoint; a property six, an element five), so 200,000 triples hold about 67,000. Until then a restore of one group with 120,000 notes inside it was accepted after 8.1 s (measured by the review of pull request #356). A JSON schema of the objects that bounded their lists would have to refer to itself at every level, and the validator of the requests, which runs before the limit on nesting below, would then recurse as deep as the objects nest.
  - **An edit whose inverse would hold more is refused with a reason.** The number is argued from 200,000 triples and holds up to about 500,000 for one kind of object (an element takes five), and about 300,000 for the items inside carried objects. An installation that raises `WEBARCHI_DATASET_TRIPLE_BUDGET` beyond that, and HealthyData's own limit with it, can hold a model with more, and the inverse of an edit of it, such as the restore of a delete, can carry more than an operation takes. Such an edit is refused before anything is written with `413` `RequestTooLarge`, the code of a change that is larger than the storage takes in one request; it was refused as `500` `StoredModelInvalid`, a defect. So is an edit whose inverse holds a list longer than the contract takes for it, which a model file can bring within any budget: the 1,000 bendpoints of a connection (a `setBendpoints` of a connection with 1,001 answered `500`). Only an inverse whose every error is such a list is too large; one with any other value that the contract refuses, such as a stored width below -1 on the twelfth object of a `setBounds`, stays `500`. The user can act on it by editing fewer objects at once only where the inverse grows with the objects edited. It does not for an import into a model that holds more, whose inverse carries the whole model, nor for the undo of an import that made one, which is refused while the import was stored, nor for the delete or edit of one object that alone holds more than an operation takes, or of the folder that holds it: such a model can then be changed only by other means, such as an import into a new model. The limit does not follow the budget: it is part of the contract that the clients are generated from, and a budget is the installation's.
- **The reads of one edit share 12 permits** (`CALLS_AT_ONCE`, as the calls of one read do, [ADR-0011](0011-read-models-over-healthydata.md)). An operation over many objects reads each of them and starts those reads together; the permits hold them to 12 HealthyData calls at a time, where a delete of the 65 components of a view had 66 calls open at once. A read that still waits when its edit has answered, as after the refusal of one object among thousands, is not started.
- **What an operation over many objects costs**, measured through the route over HealthyData in memory on the development machine: a move that names 100,000 objects that the model lacks is refused after 2 s, in which the app-api prepares their reads (20 µs per object) and makes 24 calls; one that names 10,000 after 0.2 s; one above the limit after 0.1 s, by the contract. An operation over objects that exist reads each of them, in a few calls per object, 12 at a time. Reading the objects of an operation in sets, one search per chunk as the read models do, would take that cost away; it is not part of this decision. Three operations cost more than their items until issue #359: `duplicate`, `addComponents`, and `restore` computed the version of every object by a walk over all triples of the change, and placed every object at the end of its list by a walk over the list, so their time grew with the square of their items. Measured by the review of pull request #356 through the route, as dry runs: `duplicate` of one element 1,000, 2,000, and 4,000 times took 0.6, 2.4, and 6.7 s; `addComponents` of as many notes 0.6, 3.4, and 11.1 s; `restore` of as many notes 0.6, 3.5, and 10.7 s, far below the limit of 100,000 items and on the thread that serves every request. They now compute the versions of all their objects in one pass over the triples (`objectVersions`), and keep the end of every list as they fill it, as `delete` does for the versions of its targets and the view edits for the versions of their inverse. A performance test holds the app-api's own time for four times the items, its `Server-Timing` less its HealthyData calls, to less than eight times the time for 1,000 (`apps/app-api/test/operation-cost.performance.ts`): measured 2 to 4 times, where it was 15 to 21 times before. And a `delete` read a target once for every time the request named it (10,008 calls for one component named 10,000 times); a `delete`, a `restore`, and a `duplicate` now refuse a target named twice before they read, with `400` `InvalidObject`, as `move` and the view edits did. A `duplicate` read and copied its original once for every time it was named, so that its copies were bounded by the number of targets rather than by the model (measured by the review of pull request #422: 40 copies of a view of 1,000 diagram objects took 6.7 s as a dry run). A client sends each object once: the web removes the repeats of a selection before it sends a delete or a duplicate, since a selection in a view holds one entry for every figure, and two figures of one concept name it twice.
- **The objects of an operation nest at most 256 levels deep**, the limit of a model file (`MAX_XML_DEPTH`, [ADR-0007](0007-rdf-mapping-of-models.md)), below the few objects of the operation itself (a compound, the operation, a restored object or a snapshot). A restore or a paste whose objects nested some thousands deep, a few hundred kilobytes of JSON, overflowed the stack of the walks over the model and answered 500; it now answers `400` `InvalidObject` before anything is read. The limit is on one operation; the nesting that many operations build up in a stored model is the next point.
- **An edit leaves no object deeper in the model's file than 252 levels** (`MAX_OBJECT_DEPTH`, the model being 1; issue #360, 2026-12-06). Until then nothing bounded the nesting that edits build up: a folder moved into a folder again and again, objects nested one by one in a view, or a restore of nested groups under a nested container gave a model whose export the import refuses, as deeper than a file may nest. Every edit is now refused with `400` `NestingTooDeep`, and writes nothing, when it would leave an object with an ID deeper; the message names the object and the depth. The limit keeps an object and its parts within the 256 levels of a file in both export formats, so that an edit that only gives an object a part one level below it (its bounds, bendpoints, properties, features, documentation, or content) never needs the check: the export of any model that the edits build opens again, as a model file and as an Open Exchange file. The exchange format binds: it writes every view 4 levels deep, a level deeper than a view of a top-level folder lies in a model file, and the style of a diagram object 3 levels below it, so that an object 252 levels deep in a model file has its style 256 deep in an exchange file (`MAX_OBJECT_DEPTH` is derived from these levels in `packages/archimate-io/src/xml-limits.ts`, and `packages/exchange/test/nesting-depth.test.ts` holds the writer to them). The check is made once, on the change that an operation built, whatever the operation (`apps/app-api/src/models/nesting.ts`): every object that the change puts in a container, new or moved, lies a level below that container, whose depth is read up through the stored containers to the model; a move that takes an object deeper takes what it contains along, which is read down, level by level. Whether a move goes deeper is told by the chains of its two containers up to the first container they share, so that a move within a view reads no folders; a move to a deeper place costs a read of the view's folders and one search per level of what the object holds, at once (2 calls in 1 round trip for a move into the figure of an element of Archisurance, `apps/app-api/test/reads-at-once.test.ts`). The objects of one change are checked together: their chains share their reads, also those that the move of a folder's objects read already, and what the objects that move deeper hold is read for all of them at once, one search per level, so that a move of many objects costs the levels and not a round trip per object (the 67 elements of Archisurance's Business folders moved a level deeper: 25 round trips, where the check object by object made 99). An import into a model, a CSV import, and a `replaceModel` check their whole next model instead (`objectMadeTooDeep` of `archimate-io`): they refuse an object that would lie too deep and deeper than it lies in the stored model, or is new, so that in a model stored before this limit with objects deeper they refuse only what they make deeper, as the edits do. Every import of a file into a new model or a template refuses a model whose objects lie too deep (`deepestObject`) ([ADR-0007](0007-rdf-mapping-of-models.md), "The import"). The walks of the editor up the containers of an object follow a chain as long as a file may nest, where they stopped at 100 levels: a create in a folder deeper than that was refused as `500` `StoredModelInvalid`, and a component nested deeper was taken for one of another view.
- **Generate View lays out in a process of its own, one layout at a time, within 5 s and 512 MiB** (`LAYOUT_BUDGET_MS`, `LAYOUT_MEMORY_MB`). ELK's layered layout blocks its thread for as long as it takes, and its cost follows the shape of the graph more than its size, so no number of objects bounds it. Measured with the real layout (`layeredLayout`) on generated graphs of objects of 120 by 55, on the development machine, which other work shared at the time:

  | Graph | Objects | Relationships | Time |
  | --- | --- | --- | --- |
  | one object with all others around it | 1,000 | 999 | 0.5 s |
  | relationships between objects at random | 500 | 1,000 | 0.8 s |
  | the same | 1,000 | 1,000 | 0.5 s |
  | the same | 1,000 | 2,000 | 4.7 s |
  | the same | 500 | 2,000 | 5.3 to 6.0 s |
  | two halves, every relationship from one to the other | 1,000 | 1,000 | 2.4 s |
  | a chain of 99 relationships, with 201 more that reach far along it | 100 | 300 | 2.2 s |
  | a chain of 199, with 201 more that reach far along it | 200 | 400 | 5.5 s |
  | a chain of 499, with 501 more that reach far along it | 500 | 1,000 | 39 s |

  A bound on the size that keeps the last shape within a second would refuse most views that lay out in well under one; a bound that allows those lets the last shape run for most of a minute. So the bound is time, and memory beside it: within its 5 s a layout also takes memory by its shape, 2.9 GiB resident for a chain of 1,000 objects with 3,000 relationships (measured by the review of pull request #356).

  **A process, not a thread.** The layout runs in a process of its own (`layout-worker.ts`), started at the first layout (0.2 s) and kept; the thread of the requests goes on meanwhile (the longest gap of a timer of 10 ms during a stopped layout: 10 ms). The first form of this decision ran it in a worker thread of the app-api's process. A thread cannot hold a limit on its memory safely: Node ends a thread that reaches its limit (`resourceLimits`), but the engine can abort the whole process before the thread has ended. Measured with the layout in a worker thread: with a limit of 64 MiB, a thread that had made one layout and ran out of memory on its next ended the whole process in 8 of 10 runs; with limits of 128 to 512 MiB the thread ended alone in 30 of 30 such runs, and on a fresh thread in 36 of 36, but in a series of seven layouts at 256 MiB the process ended once. An app-api that ends takes every request and event stream along, so the layout has a process, which ends alone, is stopped by a signal, and keeps the layout's memory out of the app-api's own.

  **One layout at a time, each with its own budget.** One layout runs at a time, so that layouts take one processor at most; the others wait their turn, in the order they were asked for. The limits of a layout, with the answer beyond each:

  | Limit | Number | Beyond it |
  | --- | --- | --- |
  | the time of the layout, from the moment the layout process begins it | 5 s (`LAYOUT_BUDGET_MS`) | the process is stopped; `503` `LayoutTimeout`, with the number of objects and connections that the view would hold and the advice to generate the view for fewer elements |
  | the memory of the layout: the heap of the layout process | 512 MiB (`LAYOUT_MEMORY_MB`) | the process ends; `503` `LayoutOutOfMemory`, with the same numbers and advice |
  | the depth of the layout: the stack of the layout process | the engine's default, no number of this decision; a chain of some thousands of objects, each related to the next (about 6,300 where it was last measured; it follows the engine's version) | the layout fails and its process is replaced; `503` `LayoutTooDeep`, with the same numbers and advice |
  | the wait of the layout, from the moment it is asked for until the process begins it | 10 s (`LAYOUT_WAIT_MS`) | the layout is not begun; `503` `LayoutBusy`, which says that the layout waited behind others and to generate the view again, without the advice to take fewer elements |
  | the start of a layout process, until it says that it has loaded ELK | 5 s (`LAYOUT_START_MS`) | the process is stopped, and replaced when a layout waits for it; no answer of its own: the layout that waits is made by the next process, or refused as busy at the end of its own wait |

  The layout process says when it has loaded ELK, and the budget counts from the moment it is given the graph after that: neither the wait for a turn nor the start of a process takes from it. The first form counted the budget from the moment the layout was asked for, so a layout behind one that ran out its budget was started with what was left of its own, on a process that still had to start, and refused with the advice to take fewer elements without having run. The wait is twice the budget, so that a layout behind one that runs out its budget is still made; one request is therefore answered within 15 s of waiting and layout. A process that is stopped, by its time, its memory, or its stack, is replaced at once, so that the next layout finds one starting or ready. The four answers are `503`, as a validation that did not finish in time; nothing is written. A dry run, a commit, and each repetition after a collision lay out again, each within the limits.

  Five seconds are enough for a thousand objects with two thousand relationships at random. 512 MiB are enough for every graph of the table that finishes within the 5 s: measured in the layout process, each was made as fast with that limit as without one (the layout of 1,000 objects with 2,000 relationships at random at a peak of 0.4 GiB resident), where with 256 MiB the layout of 500 objects with 2,000 slowed from 4.8 s to 6.4 s. The chains of 500 and of 1,000 objects end by their memory after 2 to 3 s, with the layout process at 0.7 GiB resident at its peak, the heap and what the engine holds beside it, and the app-api's process unchanged.

  Measured with these limits, the scenarios of the review: after a layout that ran out its 5 s, layouts of two objects asked 0 to 0.5 s after it were all made, 4.8 to 5.3 s after they were asked for (in the first form all refused but the last); with a layout of two objects every 100 ms for 10 s behind one heavy layout, 99 of 99 were made (1 of 99).

  **The depth of a graph, and a process that does not start** (the second review of pull request #356). ELK follows the edges of a graph by recursion, so a graph in which very many objects follow one another, each related to the next, runs out of the stack before it runs out of time: on the stack of the layout process a chain of some thousands of objects is the most that is laid out (the second review measured between 7,000 and 8,000, the third between 6,300 and 6,400 at the pull request's head: the number follows the engine's version and its stack, and is recorded as a measurement, not as a limit), a longer one fails within a second, and so does a view within the contract, 1,000 selected elements each related to 8 of a chain of 8,000 (9,000 objects, 15,999 connections). That failure was an error of the app-api, `500`; now the layout process says that the engine ran out of its stack, and the answer is `LayoutTooDeep`, a refusal of its own: neither the time nor the memory of the other answers was what ended it, and the advice is the same. The process is replaced, as after a layout stopped for its time: the engine was stopped wherever it was, and is not given the next graph. The stack is not made larger. The first form's thread had four times the stack and laid out a chain of 20,000, but with that stack the view above takes 7 to 9 s, beyond its budget, so it is refused either way (both measured by that review); and the engine's option for a larger stack only tells the engine how much it may use, not the system to give it, so whether a number is safe depends on the system, which was not measured. A layout process that does not say that it is ready within 5 s (`LAYOUT_START_MS`; a start takes 0.2 s) is stopped: before, nothing ended a process that hung while it started, and every layout after it waited its 10 s and was refused as busy until the app-api started again. It is replaced only while a layout waits for it, so that processes that do not start are not started in a circle; without one, the next layout starts a process. No way is known to make a process hang at its start from a request; the bound is for a failure of the machine.

  **What this does not bound.** There is no share per caller: every caller's layouts delay the others' by their own duration. One caller who asks for a slow layout every second holds the turn most of the time: measured, of five layouts of two objects asked for meanwhile, one was made after 10.1 s and four were refused as busy after their 10 s; of the caller's own fifteen, five ran out their budget and ten were refused as busy. The honest caller is told that the layout is busy, not that the view is too large; a share per caller is not part of this decision. And a layout that runs at the moment the app-api's process is killed, where it cannot stop the layout process itself, runs on to its end before its process ends.

**The mutation token** (superseded): the app-api read `HEALTHYDATA_MUTATION_TOKEN` from its server configuration, and without it operations answered 503 `WritesDisabled`. Since HealthyData's phase 1 (W4 of the HealthyData authentication plan, 2026-10-21) the stacks no longer set it, and since HealthyData removed the token (its pull request #35) the app-api no longer reads it: its client credential authorises edits, and HealthyData's `401` or `403` on a write answers `WritesDisabled` ([ADR-0015](0015-access-to-healthydata.md)).

**An import into a model and its inverse work on the whole model** (iteration 17). `importModel` imports an `.archimate` file into the model as Archi's model importer does, and `replaceModel` sets the whole content of the model, as the inverse of the import and of itself. Both read the model whole, as the export does, compute the next model in memory, check it with Archi's model checker (400 `ModelCheckFailed`, with the problems), and write the difference of the triples of the mapping. The two rules of an ID that only an address asks are asked of the objects that an import brings in, not of those that the model held, and not of `replaceModel`, which puts back what was stored (issue #326, [ADR-0007](0007-rdf-mapping-of-models.md)). `replaceModel` expects the version of the whole content, a hash of all those triples, so that an undo meets every change that another session made in between (409 `ConflictingChange`); an import itself is built again from a new read when another write collides with it, as every operation is. `importCsv` imports Archi's CSV files (their texts) the same way, with Archi's CSV importer and the relationship rules installed in OneDB. The route `POST /api/models/:modelId/import` takes the file as `application/octet-stream` and applies `importModel`; its answer carries Archi's status log (`importLog`). A file that is no model answers 400 `InvalidFile`, and what Archi's importer refuses 400 `ImportConflict`, both with the problems.

**The demo model is installed only when it is missing** (the user, 2026-10-11), so edits to it are kept. Switching the install profile to `empty` and back to `demo` restores it.

## Consequences

- **The command stack of iteration 10** keeps one entry per operation, with the inverse from the answer. Undo and redo are new operations, as ADR-0009 and the development agreements foresee.
- **Edits of one model commit one after another.** HealthyData already runs all validated writes one at a time, so this costs nothing but a repetition when two edits collide.
- **The read models gain a `version` per object, and one call** for the check of the last change.
- **The web gets the operations from the generated app-api client.** It sends operations and never triples (`AGENTS.md`).
