# Performance: analysis and plan

Status (2026-12-03): phases A to F are carried out, with the issues of the milestone [Performance plan](https://github.com/SynArch-NL/WebArchi/milestone/1): A with #67, #68, and #70; B with #69 and #107; C with #71, without C4, which was dropped (decision 5); D with #210 to #214; E with #74; F with #72, #76, #77, and #75, which was split into #245, #246, #248, and #249, F2 and F7 changed as section 4.7 says and F3 not built (#247). B5, a key of the client on an operation, and phase G, the requests to HealthyData, wait for the user's decisions #79 and #80. Whether the view of 500 objects gets a settle time of its own, which phase D did not set, is the user's decision #347.

Written on 2026-11-06, on `main` at `f132170`; the sections below record the analysis and the plan, with the result of each phase where it was built. The user decided the first nine questions of section 6 the same day, and the tenth and eleventh, which the review raised, on 2026-11-07.

## 0. Request (the user, 2026-11-06)

A thorough analysis of WebArchi's performance as it is now. On the preview, drags of objects in a view that follow each other quickly lead to a delay in which the object is seen jumping back and forth; it looks like a delay in the processing. The goal for now is a plan that can be carried out at a later moment.

## 1. Summary

- **The jumping is reproduced, and it is a fault in the order of things, not only slowness.** After a drag the view is read again. A read that began before a later drag was stored arrives while that later drag is already on the screen, and the editor shows it: the object goes back to where the earlier drag left it, and forward again when the next read arrives (section 3.1).
- **It also loses work.** A drag that starts while the object stands at the old place moves it from there. In the measurements one of five quick drags was lost without a message, and with a slower server a drag took hold of the group behind the object, because the object had jumped away from under the pointer.
- **How long the object can jump is the time of the write and the read after it together.** That is 0.25 s on the development server and 0.67 s with 200 ms added to every request. The preview could not be measured from here then; on 2026-11-11 it measured 0.25 s too ([measurements/performance-preview-baseline.md](measurements/performance-preview-baseline.md)). The development machine of the earlier measurements was two to four times slower than this server.
- **Every edit reads everything again.** One move of one object is followed by 7 reads in the smallest workbench (55 HealthyData calls beside the 6 of the write) and, read from the code, by 10 to 13 in an ordinary session. Only the read of the view can have changed.
- **The write itself is two HealthyData transactions:** the dry run (51 ms) and the commit (63 ms) are 114 of its 120 ms. The app-api's own work and its four reads are the rest.
- **The engine is not the cause on an ordinary view:** a pointer move costs 0.2 ms at 37 objects. At 500 objects and 599 connections it costs 6.4 ms (9.9 ms at the 95th percentile), which a slower machine does not fit in a frame.
- **Nothing is compressed:** the view of 500 objects travels as 540 kB of JSON (49 kB with gzip), and the web's 1.3 MB of JavaScript goes out as it is.

The plan, in the order of section 5: measure and guard (A); the screen keeps the user's own edits, which ends the jumping and the lost drags at any speed (B); read again only what an edit can have changed, once per burst of edits (C); a cheaper redraw (D); the engine on large views (E); the app-api and the transport (F); requests to HealthyData (G), which need the user's approval.

## 2. How it was measured

- **The stack:** `webarchi-smoke`, rebuilt from clean, with HealthyData `main` `67ffd6f` and the app-api and web of `907f408` (the content of `main` at `f132170`). Taken down afterwards.
- **The machine:** one machine for all these measurements, not the preview's host. Two measurements exist on this machine and on the machine of the earlier reports, which ran the preview beside its measurements then ([measurements/iteration14-mutations.md](measurements/iteration14-mutations.md)):
  - `pnpm measure:view`, the view of 500 objects: a median of 0.52 s here (read 0.34 s, scene 41 ms, drawing 20 ms), 1.45 to 2.07 s there ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md));
  - a `setBounds` of one object: 0.12 s here with 6 HealthyData calls, 0.23 to 0.29 s there with 5.

  That machine was two to four times slower. The preview's host of today is as fast as this server: workset A3 measured it on 2026-11-11 ([measurements/performance-preview-baseline.md](measurements/performance-preview-baseline.md)). The durations below are those of the faster machine.
- **The browser:** Chromium through Playwright, 1440 by 900, the admin's session, HTTP/2 to nginx.
- **The measurement:** a temporary Playwright file, not committed (workset A1 makes it `pnpm measure:drag`). In the page it samples the place of the dragged object's node every frame, records the pointer's presses and releases, counts the fetches under way, and takes the requests with their `Server-Timing` from the browser's resource timing. A run is settled when no fetch is under way and none started for 1.2 s.
- **The scenarios,** on a copy of Archisurance in its Layered View (37 objects, 28 connections), after one edit to warm the model up:
  - S1: one drag of one object, seven times, each until everything is read again;
  - S2: five drags of the same object, 24 px to the right each, with 80, 250, and 600 ms between a release and the next press; a drag itself takes about 115 ms; every press is where the object was dropped last, as a user aims;
  - S3: one drag each of four different objects, 150 ms apart;
  - S4: 240 synthetic pointer moves over a pressed object, each timed;
  - S5: one drag in the generated view of 500 objects and 599 connections, and S4 on it.
- **Three configurations:**
  - *base*: the demo model, the model of 500 objects, and the copy, about 49,000 triples (derived from the count below);
  - *larger*: five more copies of Archisurance, 84,684 triples counted in the dataset;
  - *slower*: the larger dataset, with every request of the page held for 200 ms before it is sent, as a stand-in for a slower server and a network. It is an emulation, not the preview.
- **HealthyData's own durations** come from its audit lines, which carry `durationMs` for every write call: 179 dry runs and 179 commits of at most 12 inserted triples.
- **Read from the code, not measured,** is marked so below. Line numbers are those of `907f408`.

## 3. Findings

### 3.1 Quick drags: a read older than the screen's own edits is shown

**What happens.** A drag ends in the engine, which keeps the changed scene and reports it (`packages/diagram/src/dom.ts:1306-1320`). The editor sends one operation through the command stack (`apps/web/src/workbench/views/ViewEditor.tsx:925-1049`), which runs the edits of a model one after another (`packages/editing/src/command-stack.ts:174-183`). The answer marks every read of the model stale (`apps/web/src/editing/EditingContext.tsx:80-86`, `141-159`), the view is fetched again, and the new scene goes to the engine (`ViewEditor.tsx:2421-2438`).

The engine holds a scene from outside only while a drag, a resize, a bendpoint drag, or moves by the keys are under way (`dom.ts:1494-1509`; the user's decision of 2026-10-14 in [ADR-0008](adr/0008-diagram-storage.md)). Between two gestures it takes the scene at once. So when a second drag has ended before the read after the first one arrives, that read replaces the scene that shows the second drag: it holds the first drag and not the second. The read after the second drag then brings the object forward again.

**Measured,** five drags 80 ms apart on the base configuration, the object's place by time since the first press (D: by the drag, R: by a read):

| Time | Place | By | What it is |
| ---: | ---: | --- | --- |
| 83 ms | 420 | D | drag 1 dropped |
| 300 ms | 444 | D | drag 2 dropped |
| 385 ms | 420 | R | the read after edit 1: the object jumps back 24 px |
| 516 ms | 444 | D | drag 3, started from 420: it should have ended at 468 |
| 733 ms | 468 | D | drag 4 |
| 950 ms | 492 | D | drag 5 |
| 1019 ms | 468 | R | the read after edit 4: back again |
| 1242 ms | 492 | R | the read after edit 5 |

The object ends at 492 where five drags of 24 px should have brought it to 516. The operation of drag 3 asked for the place that was stored already: the app-api answered in 20 ms with 4 HealthyData calls and wrote nothing. No message tells the user.

| Configuration | Between drags | Jumps | End |
| --- | ---: | ---: | --- |
| base | 80 ms | 3 | one drag lost (492 for 516) |
| base | 250 ms | 0 | right |
| base | 600 ms | 0 | right |
| larger | 80 ms | 3 | one drag lost |
| larger | 250, 600 ms | 0 | right |
| slower | 80 ms | 5 | wrong (520 for 516): the fifth drag moved the group behind the object, see below |
| slower | 250 ms | 2 | right, after jumping back and forward at the end |
| slower | 600 ms | 0 | right |
| slower, four objects (S3) | 150 ms | 6 | right; each object jumped back and forward |

In the slower run with 80 ms the object stood at 492 after four drags, and a read put it back at 420. During the fifth drag it took the places 424, 436, and 448, which are on the grid of the group that holds it and not on its own. Derived from those places, as only the object was sampled: the fifth press, aimed at 492, met the group, and the drag moved the group with everything in it by 28 px. The object then walked 444, 468, 492, 520 for 1.4 s after the last release.

**Why no conflict stops it.** An edit expects the versions of the read the engine shows, and the client's own versions move that expectation on over its own earlier edits (`OwnVersions.rebase` in `packages/editing/src/own-versions.ts`), rightly so for two edits in a row. A `setBounds` built on the stale scene is therefore accepted: the versions are the client's own, only the place it starts from is old.

**The window.** A jump can happen from a release until the read after that edit is shown: the write and the read together. Measured for one drag (S1, medians):

| | base | larger | slower |
| --- | ---: | ---: | ---: |
| The write (`POST …/operations`) | 120 ms | 132 ms | 340 ms |
| The read of the view after it | 125 ms | 116 ms | 327 ms |
| The view shown again after the release | 249 ms | 252 ms | 670 ms |
| The same in the view of 500 objects | 501 ms | 481 ms | 908 ms |

The size of the dataset hardly matters here (49,000 against 85,000 triples). The speed of the server and the network do. A next drag that ends within this window meets the fault. On a host like the earlier development machine that is an estimated 0.5 to 1 s after every release; workset A3 measures the preview's own.

**The same cause elsewhere.** A resize, a bendpoint drag, and moves by the arrow keys end through the same `onChange` and are affected in the same way (read from the code). Whether a text field under edit in the properties, the tree's rename, and the label editor of a view keep what the user types when a read arrives is not examined yet; workset B2 does.

**A second effect, read from the code and not reproduced:** a view opened for a concept ("Used in Views", an issue of the Validator) selects and reveals that concept's figure again on every changed read (`ViewEditor.tsx:2617-2627`, an effect that depends on the scene). After a drag of another object the selection would go back to the first one.

### 3.2 Every edit reads everything again

`invalidateModel` marks every read under the model stale, images excepted, and the list of models (`EditingContext.tsx:80-86`); everything that is shown fetches again, and a fetch under way is cancelled and started again (`apps/web/src/api/queries.ts:56-67`).

**Measured,** one move of one object, with one view open, the Views folder open, and the moved object selected, which is the smallest workbench:

| Read | Time | HealthyData calls | Can a move change it? |
| --- | ---: | ---: | --- |
| the model | 45 ms | 5 | only its last change, which the write's answer carries |
| the top folders of the tree | 104 ms | 13 | no |
| the view | 132 ms | 11 | yes |
| the concept of the selection | 39 ms | 5 | no |
| its relations | 105 ms | 7 | no |
| the views that use it | 110 ms | 9 | no |
| the open folder of the tree | 93 ms | 5 | no |

Seven reads and 55 HealthyData calls beside the 6 of the write: 61 calls for one move, of which 17 are needed. Five drags in a row gave 28 to 35 reads; four drags of different objects 37.

**Read from the code:** every other open view tab adds one read, also when hidden; every other open folder one; a filter in the tree and the Properties and Label tabs one each. An ordinary session comes to 10 reads per edit, and to 13 when the drag starts with a press on another object, as the properties then read three answers that are stale already.

**What it costs beyond its own time:**

- every model read pays three fixed HealthyData calls in a row before and around its own: the user's role on the model, which is not cached (`apps/app-api/src/access/grants.ts:159-166`), and the model's own triples before and after, as the check that no write came in between (`apps/app-api/src/models/reader.ts:544-568`);
- a write during a read makes the app-api run the whole read once more (`reader.ts:552-567`), and quick edits are exactly when reads and writes overlap;
- a fetch that the web cancels goes on in the app-api: its HealthyData calls end only by their timeout (read from the code: nothing in `apps/app-api/src/app.ts` follows a closed request);
- the reads of one burst compete with each other and with the next write in HealthyData, one Node process with a pool of ten database connections by default (read from the code).

### 3.3 The write

A `setBounds` of one object, as the app-api does it (read from the code, the count confirmed by `Server-Timing`: 6 calls):

1. the user's role on the model: one search, before anything else, not cached (`apps/app-api/src/access/authorization.ts:73-76`);
2. three reads at once: the component, the resources it owns, and the model with its last change (`snapshot` in `apps/app-api/src/models/editor/context.ts`);
3. the dry run of the transaction, which validates the planned state and gives the state hash;
4. the commit with that hash, which validates the written state again.

**Measured:** the write takes 120 ms, of which 117 ms in HealthyData. HealthyData's own audit lines give the dry run 51 ms (46 to 57 ms between the quartiles) and the commit 63 ms (58 to 69 ms); the four reads share what is left. Both transaction calls take HealthyData's one validation lock, so every write of the dataset waits for every other, across models and users, dry runs included (HealthyData `src/infrastructure/onedb-triples/triple.service.ts`, read from the code).

- **Since iteration 20** every request pays the role lookup: one call and one round trip more than the 5 calls of the earlier measurements ([measurements/iteration14-mutations.md](measurements/iteration14-mutations.md)). Once per user per 30 s two more calls read the user and the credential, one after the other, for every request that meets the expired cache at that moment (`apps/app-api/src/access/authentication.ts:87-103`); one write of S5 showed 8 calls.
- **A move into another container** (`reparentComponents`) walks the destination's containers and the object's own chain up to the view one level after another, reads the view twice, and reads the places taken in the destination: 9 calls before authentication (iteration 14), about 7 round trips in a row (read from the code).
- **The first edit after an import** took about 0.75 s (dry run 0.5 s, commit 0.24 s) against 0.12 s for the edits after it, 27 times in these runs. Whether the import or the model's first last change causes it is not established; iteration 10 fixed an earlier form of it ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md), "Correction").
- **The edits of one browser tab wait for each other** in the command stack: five quick drags are five writes in a row, and the fifth is stored five write times after its release. That is the order ADR-0014 asks for; it makes the write time count per edit of a burst.

### 3.4 The reads

- **The view** takes one round trip per level of nesting, with the connections as a level, after three calls at once, then the references, between the three fixed calls: 11 calls in about 7 round trips for the Layered View, 19 calls for the view of 500 objects (`reader.ts:1332-1378`, `1812-1856`).
- **The view of 500 objects:** 373 ms for the read after a move, of which 316 ms in HealthyData and about 55 ms in the app-api itself (parsing HealthyData's JSON, building the objects, a hash per component for its version), for 539,662 bytes.
- **No read is cached or conditional:** only the image route answers `ETag` and `304` (`apps/app-api/src/routes/read-models.ts:454-458`). The model's own triples are a token that every edit changes, used inside the app-api only. After the user's own edit a conditional read cannot help, as the token has just changed; it would help the reads after the 60 s of freshness and on a return to the window.
- **The budgets of the reads are met with room** on this machine: a view of Archisurance in 0.13 s against 2 s, the view of 500 objects opened in 0.52 s against 2 s (development agreements §9).

### 3.5 The redraw after a read

Read from the code, with the measurements named:

- **Every read rebuilds the whole scene and replaces every node of the view.** The scene's objects are all new, the engine compares by identity (`dom.ts:292-337`, `466-473`), and a connection is always drawn anew (`dom.ts:486`). The moved result was on the screen already. The GUI tests met this as nodes that were detached while they were measured (`tests/gui/support.ts`, `boxOf`, pull request #52).
- **The text is measured again without a cache** (`packages/notation/src/text.ts:298-318`). The scene of 500 objects took 15 to 23 ms here; the earlier machine measured 0.11 to 0.21 s for the scene and 0.09 to 0.12 s for the drawing at opening.
- **The view editor renders five to six times per edit:** the editing context's value changes three times (busy, the revision, the undo label), and the model's answer, the view's answer, and the activation of the view follow (`EditingContext.tsx:224-227`, `ViewEditor.tsx:2630-2689`). It is one component of 3,400 lines; the tree's rows and the property sections render along, though they use the context's stable functions only. Not profiled.
- **The outline** draws its whole thumbnail again for every new scene.
- **The timing in the browser covers the opening only:** `webarchi:draw` wraps the engine's start, not its updates (`ViewEditor.tsx:2437-2440`).

### 3.6 The engine during a drag

| View | Objects | Connections | A pointer move, median | 95th percentile |
| --- | ---: | ---: | ---: | ---: |
| Layered View of Archisurance | 37 | 28 | 0.2 ms | 0.3 ms |
| the generated view | 500 | 599 | 6.4 ms | 9.9 ms |

The handler's own time, with style and layout forced after it (0.1 ms); painting is not in it. Read from the code, why it grows:

- every pointer event is handled at once, with no step per frame (`dom.ts:1389`), and reads the canvas's box first (`dom.ts:779-782`);
- with the grid's snap on, most events give the same place as the one before, and the scene is built again all the same (`dom.ts:1138-1181`);
- the line jumps are worked out for every connection against every other at every event (`packages/notation/src/scene.ts:1001-1021`), which grows with the square of the connections;
- a selection of several objects moves one object at a time, each with its own pass (`packages/diagram/src/interactions.ts:464-470`);
- the selection's handles are removed and made again at every event (`dom.ts:513-597`).

On an ordinary view this is not what the user sees. On a view of hundreds of connections, on a machine a few times slower than this one, a drag drops below the screen's frame rate.

### 3.7 The transport

- **nginx compresses nothing** (measured: no `content-encoding`; `apps/web/nginx.conf` has no `gzip`). The view of 500 objects is 539,662 bytes and 48,848 with gzip; the Layered View 30,157 and 4,192. The web's two large scripts are 598,768 and 727,983 bytes and its style sheet 151,541, sent as they are, once per release as they are immutable; the first of them is 156,913 bytes with gzip.
- **The browser speaks HTTP/2 to nginx** (measured), so the reads of a burst share a connection. nginx opens a new connection to the app-api for every request (`nginx.conf:43-47`; read from the code), which costs little inside Docker.
- **The app-api reaches HealthyData directly** with its client certificate, without a proxy between them, through an agent with default settings: HTTP/1.1, no limit on connections (`packages/healthydata-client/src/client-certificate.ts:173`; read from the code). After a pause, the first calls may pay new TLS handshakes; not measured.
- **`Server-Timing` is on every answer** of the app-api and reaches the browser through nginx, with the HealthyData time and calls. The app-api logs the response time of every request.

### 3.8 What no measurement covers today

- No measurement or budget covered an edit as the user meets it when this was written: from the release until the screen is settled, the requests an edit causes, or edits in a row. The mutation budget is that of one request, the view's that of opening. Workset A4 set the budgets of an edit in the development agreements §9 (issue #70).
- No test makes two edits in a row faster than the read after the first: the GUI flows wait for each result.
- The preview's own durations were not known here when this was written; workset A3 read them on 2026-11-11 from its app-api's log of every request's time and HealthyData's audit of every transaction, without touching its data ([measurements/performance-preview-baseline.md](measurements/performance-preview-baseline.md)). Its answers carry `Server-Timing` too, which no log keeps; the user read the counts of HealthyData calls from it in the browser the same day.

## 4. Plan

### 4.1 Principles

1. **The screen never shows a state older than the user's own last edit.** A read that does not hold an edit the user has made waits or is dropped; a refused edit goes back to the state before it, never behind the user's earlier edits that were stored, and nothing built on it is stored.
2. **The read stays the truth.** The web still shows what the app-api answers and holds no rules of its own (AGENTS.md); what changes is which reads are made, and when one is shown.
3. **After an edit, read what the edit can have changed, and nothing while more edits are under way.**
4. **Measure first and after.** Every workset names its number before and after, from `pnpm measure:drag` and the existing measurements.
5. **Without a change to HealthyData first.** Phases A to F stay inside WebArchi. Phase G is requests to HealthyData and needs the user's approval for each.
6. **Smoke tests go with the worksets** that change a flow, as the agreements ask; the frozen drawings of the notation change only on purpose.

### 4.2 Phase A: measure and guard

| # | Workset | Result |
| --- | --- | --- |
| A1 | `pnpm measure:drag`: the temporary measurement as `tests/gui/measure/drag.spec.ts` with scenarios S1 to S5, the option of a delay per request, and its results in `test-results/measurements/`. Each of the two measurement commands selects its own file: `pnpm measure:view` runs every file of the folder today, and it failed in this analysis on the temporary file beside it; `docs/testing.md` and a first `docs/measurements/` report with the numbers of section 3 | the baseline, repeatable |
| A2 | A GUI flow in the suite that fails today: quick drags in a row, with the view's read held back by the test, end where they were dropped, and the object never moves outside a drag; the same for a resize, a bendpoint drag, and a move by the keys; and a drag that the app-api refuses, right after one that it stored, leaves the first where it was dropped, a drag that waits behind a failed one is not stored, a read that arrives while ARM's dialog of a move into an element's object is open does not take that move off the screen, and an edit whose answer the test drops or replaces by `StorageUnavailable` ends with the screen showing what is stored, the relations of a concept included when the edit was a move with a relationship that ARM added; while the read after it is held back or fails, a drag changes nothing | the guard of phase B |
| A3 | The preview's baseline: the agent reads the durations and HealthyData calls of writes and view reads from the preview's own answers and logs, without changing its data (decision 9); done on 2026-11-11, the durations from its logs and the calls from its answers, [measurements/performance-preview-baseline.md](measurements/performance-preview-baseline.md) | the real window of section 3.1 |
| A4 | The budgets of an edit in the development agreements §9 (decision 3), their times set with the numbers of A1 and A3, with the machine they hold on; done with issue #70 | what phases B to F are held to |

### 4.3 Phase B: the screen keeps the user's own edits

This phase ends the jumping, the lost drag, and the drag of the wrong object, at any speed of the server. It changes the web and the editing package only.

- **B1. A read waits for the view's own edits.** The guard of an edit starts when its gesture ends with a change, as the engine reports it, and lasts until the answer: through the preparation of the operation, which after a move into an element's object reads relationships and may ask ARM's question before anything reaches the command stack (`ViewEditor.tsx:1029-1039`), through the queue, and through the write. While a guard is up, a read of the view is not given to the engine; it is kept as the last read only. When the last guard ends with its answer, the read that follows that answer is shown; a read that began before that answer is not.
  - **An edit that the app-api refuses takes along what was built on it** (decision 10). A refusal is an answer of the app-api whose code says that the edit was not made, whatever its status (`apps/app-api/src/routes/operations.ts:46-82`): a rule, a conflict, a missing object, no access, and also `DatasetFull`, `StorageRejected`, `StoredModelInvalid`, `MetamodelUnavailable`, `ValidationTimeout`, and `WritesDisabled`, which answer 500, 503, or 507. What the app-api answers before it carries the operation out is a refusal too: no session (401), no access to the model (403, `apps/app-api/src/access/authorization.ts`), a request that fails its schema, and a body that is too large. The edits of the view that wait behind it were made on a scene that holds the failed one, so they are not sent, a gesture under way ends without its result, and one message says so. Sent as they are, they would store a state that never existed: a `setBounds` carries its place in the coordinates of the container that the screen shows, so after a failed move into another container it would land in the old one at the wrong place. The engine goes back to the scene that the failed gesture started from, which holds the edits stored before it and nothing after, and the view is read again; that read is shown as any other. Today the last read is shown at once (`ViewEditor.tsx:1039-1047`), which can be older than a drag stored just before, and the edits behind a failed one are sent unchanged.
  - **An edit whose outcome is not known** may be stored or not: a lost connection, a timeout, an answer that is not the app-api's, as from something in front of it, and the app-api's `StorageUnavailable`, as it also covers a commit that HealthyData stored while its answer to the app-api was lost or late (`apps/app-api/src/models/model-store.ts:148-160`). The refusals are a list that the editing package holds; what is not on it counts as not known, so that a new answer of the app-api is never taken for a refusal by mistake. Nothing in the operations contract tells whether such an edit was stored: the last change of a model names the type of its operation, not the request. The editor does not go back first. It sends none of the edits of the view that wait behind it, ends a gesture under way, and reads everything of the model again, as after a conflict today: the edit may have stored more than the view shows, such as the relationships that ARM adds to a move, which the relations of a concept and the tree show. From phase C on that is every read that the operation can have changed. Until a read of the view that began after that moment is shown, the view takes no gesture that changes it, as a view of a reader does, and says why: a new drag would start from a scene that may hold an edit that was never stored. A read that fails or stays away is asked for again, and the view stays so until one arrives. It then shows the view's read, with a message that says that the outcome was not known and that the view shows what is stored. An edit that was stored is then on the screen but not in the undo history, as today: the answer that carried its inverse was lost. Asking for that answer again is B5.
  - The rule is a small state machine in `packages/editing` (a gesture ended with a change, handed over, answered, refused, outcome not known, a read started and arrived, a gesture started and ended), with unit tests of every order, a refusal after a stored edit, one with edits waiting behind it, a read during the preparation of an edit, a gesture tried before the read after an unknown outcome arrived, and an edit whose outcome is not known, `StorageUnavailable` included, beside a refusal with a status of the 500s and one of before the operation (401, 403), among them, so that a second shell shares it. The engine's own hold during a gesture stays as it is.
  - The expected versions keep working as they do: the edit of the next gesture expects the versions of the read the engine shows, moved on over the client's own answered edits. A change by someone else still meets `409 ConflictingChange`.
  - Edits that put nothing on the screen before their read (a creation, a paste, a delete, an undo) are counted too, so that the read after an earlier one does not undo a drag made since.
- **B2. The comparable paths** (AGENTS.md, bugs and regression control): a resize, a bendpoint drag, and moves by the keys through the same guard; a text field under edit in the properties, the tree's rename, and the label editor of a view checked against a read that arrives while the user types, with a test each and a fix where one loses input.
- **B3. A view opened for a concept selects it once,** per request, not at every read.
- **B4. The record:** ADR-0008's decision of 2026-10-14 extended (decision 1), the development agreements, and the flows of A2 green.
- **B5, optional (decision 11). An operation carries a key of the client, and the app-api answers a repeated key with what it stored,** so that an edit whose answer was lost can be asked for again, gets its inverse and its place in the undo history, and its waiting edits can go on. A change of the operations contract and of what the last change records (ADR-0014); to be weighed after phase B is built.

Acceptance: `measure:drag` shows no jump and the right end in S2 and S3 at 80, 250, and 600 ms, also with the delay; the flows of A2 pass; the existing GUI suite passes.

### 4.4 Phase C: read again only what changed, once

Built with issue #71 (C1 to C3, 2026-11-11; its measurement in [measurements/performance-phase-c.md](measurements/performance-phase-c.md)); C4 is dropped (decision 5, 2026-11-11).

- **C1. The reads that an operation can change.** A table in `packages/editing` from each operation type to the reads it can change. It covers every read that an edit of a model can change (`queryKeys` in `apps/web/src/api/queries.ts`): the list of models, which shows a model's name, the model, the tree, a folder, a search of the filtered tree, the place of an object in the tree, a concept, its relations, the views that use it, a view, the label previews, the profiles, the property keys with their usage and values, the list of images, and the images that a view has loaded. The Validator's result is not among them: it is read when the user asks for it and stays as it is after an edit, as nothing validates by itself (development plan, iteration 16). The loaded images are left out of the present invalidation, as the bytes at a path do not change by an ordinary edit; an import into a model and its inverse can put other bytes under the same path (`apps/app-api/src/models/model-import.ts:222-237`), so those operations read them again. A compound takes the union; an operation without an entry, and every refusal that asks for a re-read, reads everything, as now. A test walks the operation types of the OpenAPI document and fails for a type that has no decision; a second one fails for a read of the model that the table does not know. The model's last change comes from the write's answer.
  - First the operations that change one view only: `setBounds`, `setBendpoints`, `reorderComponents`, and the view's own settings. A plain move goes from 7 to 13 reads to 1, and from 61 HealthyData calls to 17.
- **C2. Read again when the edits handed over are done** (decision 2). An answer marks its reads stale. They are fetched when the command stack has nothing under way, no guard of B1 is up, which covers an edit from the end of its gesture through its preparation (ARM's reads and its dialog; but a question of a view behind another tab holds no reads, as the owner decided on 2026-12-28, issue #573, [ADR-0014](adr/0014-operations-api.md)), and no gesture that changes a scene (a drag, a resize, a bendpoint drag, moves by the keys) is under way in a view of the model.
  - **A read that only confirms what a gesture put on the screen** (the view after an operation that holds nothing but the gesture's own `setBounds`, `reparentComponents`, and `setBendpoints`) also waits for a quiet time after the last release and the last answer (proposed: 300 ms, set with the numbers of A1). The screen loses nothing by it, as it shows the result already. Without it the number of reads would follow the speed of a write: answered in 120 ms, a write of S2 at 80 ms ends while the next drag is under way; answered in 70 ms, as after G1, it ends before the next press, and a read would start that the next drag makes useless.
  - **A read that brings what the screen lacks** starts as soon as the stack has nothing under way and no gesture is: the tree after a rename, the view after a creation, a delete, or an undo, and the view and the panels after a move whose compound also holds what ARM added, the relationships and their connections (`packages/editing/src/arm.ts`), which the engine's scene does not show. The kind of a read follows from the operation that was sent, not from the gesture.
  - Five drags 80 or 250 ms apart are then five writes and one read of the view, where the five at 80 ms are five writes and 28 reads now (about 250 HealthyData calls against about 40). Five drags 600 ms apart stay five reads of the view, each the only read of its drag: the user then looks at the result.
  - The tree's own reads follow the same rules.
- **C3. The relations and the views that use a concept are read while the Analysis tab shows them,** and when drawing a connection needs them, not for every selection. In the touch shell they are read while their part of a sheet is in sight, and as `⊕` is dragged (issue #307). In both shells a selected connection reads the relations of its two ends, which its reconnect needs.
- **C4, dropped (decision 5, 2026-11-11). The answer of an operation carries what it changed** in the form of the read, so that a move needs no read at all. A change of the operations contract (ADR-0014); to be weighed after C1 and C2 are measured.

Acceptance: `measure:drag` counts at most one read after a plain move, and one read of the view after the five drags of S2 at 80 and at 250 ms: with the write as it is, with the delay, and, in a GUI flow whose write is answered by the test at once, with a write faster than the gap between two drags; a write answered while ARM's dialog of a later move is open starts no read; the GUI and smoke suites pass, and for every operation type a flow or test shows that what it changed is on the screen, among them a rename, a creation, and a delete while a filter of the tree that they change the matches of is on, and an import into a model with its undo that change the bytes of an image under the same path.

### 4.5 Phase D: a cheaper redraw

Split into one issue per pull request (#73): D1 #210, D2 #211, D3 #212, D4 and D5 #213, D6 #214. D1 was built with issue #210 (2026-11-25). After a drag in the view of 500 objects, the time from the view's answer to the change of its SVG fell from 119 to 78 ms at the median, and building the scene, which now compares it with the one before, rose from 19 to 25 ms (`pnpm measure:drag`, S5, on the development machine). D2 was built with issue #211 (2026-11-26): the same measurement gave 82 and 28 ms, within the spread of its runs (72 to 91 ms), as the object that S5 moves has few connections; D2 saves the new nodes of the connections that a move changes, which only a move of an object with many connections would show; that was not measured. D3 was built with issue #212 (2026-11-26): the time from the view's answer to the change of its SVG fell to 71 ms at the median (56 to 76 ms over the runs, against 72 to 91 ms with D2), with building the scene at 23 ms. About 30 ms of it is the outline, which draws its thumbnail of the 500 objects again in the same task: without it, as a first build of D3 lost it by mistake, the time was 40 ms (34 to 63 ms). D4 (#213) draws the outline after the frame. D4 and D5 were built with issue #213 (2026-11-27): the outline draws its thumbnail after the frame that shows a scene, and the canvas measure keeps the widths and line metrics it measured. Measured before and after on the same day, on the same machine, the time from the view's answer to the change of its SVG fell from 70 ms at the median (57 to 94 ms over the runs) to 49 ms (45 to 64 ms), and building the scene from 27 to 22 ms. D6 was built with issue #214 (2026-11-27): the engine's update when it takes a scene into use (`webarchi:update`), and an edit of a view from its release to its answer (`webarchi:edit-answer`) and to the read of the view that shows it (`webarchi:edit-shown`), are in the browser's performance timeline, and `pnpm measure:drag` reports them in S5. In the view of 500 objects the engine's update of the read after a drag took 0.3 ms at the median (0.3 to 0.5 ms), as D1 and D2 leave the other objects alone; the edit was answered 145 ms after the release and shown after 586 ms, which agrees with the measurement's own times of the write (140 ms) and of the view shown after the release (604 ms). Phase D set no time of its own for the screen to settle in the view of 500 objects, which the development agreements (§9) and the measurement of phase C foresaw; whether it gets one is [#347](https://github.com/SynArch-NL/WebArchi/issues/347).

| # | Workset |
| --- | --- |
| D1 | The scene keeps the objects of view nodes that did not change between two reads, so that the engine leaves their nodes alone: after a move, the read touches the moved object, its connections, and the connections whose drawn line changes because a moved route now crosses them or no longer does (their line jumps). An object is kept only when the whole scene object would be the same: what is drawn of it, the jumps included, and what the engine works with, such as its container, its bounds, and the element or the ends it refers to. An object moved into another container at the same place on the screen is a new object. Guarded by a test of that crossing, by one of such a move followed by a drag, and by tests that an equal input gives the same objects |
| D2 | A connection whose route changed is updated in place where its drawing allows: when its new drawing has the shape of the old one (the same tags and children all the way down, and a text where the old one had one), its node and its children stay, and only the attributes and texts that changed are set. A line whose jumps appear or go, or a label that appears or goes, changes the shape and is drawn anew. Guarded by engine tests of a moved connection with and without a label, and by a GUI test that the connections keep their nodes while their routes are drawn anew |
| D3 | The editing context split into its stable functions, its state, and its revision, so that the view editor, the tree's rows, and the property sections do not render for a busy flag; the activation of a view no longer follows the scene. Built as four parts that each change at their own pace: the functions, the labels of Undo and Redo, the revision with the stale reads, and the stack's state with the notices, each with its own hook; a component takes only what it shows. The view's activation follows its identity and viewpoint, and the outline is told of each scene shown. Guarded by a test that counts the renders of the view editor, the tree's rows, and the property fields while an edit is under way, and by one that a read of the view activates it no more |
| D4 | The outline draws again when a scene is shown, after the frame, not during a render |
| D5 | A cache of measured text by font and text |
| D6 | Timings of the engine's update and of an edit (release, answer, shown) in the browser's performance timeline, used by `measure:drag` |

Acceptance: after a move the nodes of the other objects are the same nodes (a GUI test); the scene and update of the view of 500 objects after a move are measured before and after; the frozen drawings of the notation are unchanged.

### 4.6 Phase E: the engine during a drag

Built with issue #74 (E1 to E5, 2026-11-24; its measurement in [measurements/performance-phase-e.md](measurements/performance-phase-e.md)): a pointer move in the view of 500 objects costs 1.5 ms at the 95th percentile, against 10.3 ms before.

| # | Workset |
| --- | --- |
| E1 | One update per frame: pointer moves are taken together, and the last one is handled before a release. With it, the timing of that frame's work in the browser's performance timeline (the engine's part of D6), which the acceptance below measures |
| E2 | A move that gives the same snapped place as the one before builds no new scene. The container under the pointer and its feedback are still worked out for every move, as they follow the pointer and not the snapped place (`dom.ts:1165-1171`), and a release takes the container from them: a test crosses a container's edge within one step of the grid |
| E3 | Line jumps are worked out for the connections whose routes changed and those near them |
| E4 | A selection of several objects moves in one pass |
| E5 | The selection's handles move with their object and are not made again |

Acceptance: the work that the pointer moves of S5 cause, wherever it runs, within the budget of decision 3 (proposed: 4 ms at the 95th percentile, against 9.9 ms now on the development server; A4 names the machine that the times hold on). After E1 that work is in the frame's callback and no longer in the handler that S4 times today, so `measure:drag` then takes the scene, the update of the nodes, and style and layout of each frame of the drag from E1's timing; line jumps identical to those of a full redraw.

### 4.7 Phase F: the app-api and the transport

Split into one issue per pull request (#75): F1 #245, F2 #246, F3 #247, F4, F5, and F8 #248, and F7 #249; F6 is #72, F9 #77, and F10 #76. F1 was built with issue #245 (2026-11-27): a user's role on a model is kept for 5 s from when it was asked, and forgotten after every write of users and grants and at a model's deletion; none is kept while a model's deletion runs, and after a write or a deletion that failed none until the write's time limit has passed. In S1 of `pnpm measure:drag`, the read of the view after a drag makes 10 HealthyData calls instead of 11, and the write 5 instead of 6 when the role was looked up within the 5 s before. F2 was built with issue #246 (2026-11-27): requests for the same user that arrive together share one lookup, and a lookup under way when the instance's own write forgets the user keeps nothing. The user and its credential are still read one after the other, not at once as the row below expected: read at once, the second read needed a second connection of HealthyData to PostgreSQL, whose pool had closed it after 10 s of quiet (as F7 measured), and a read of a view in which the user was missed took 51 ms in HealthyData instead of 34 (the median of the reads with 12 calls, while reads every 1.5 s kept the app-api's connections to HealthyData open). One after the other, a missed user costs about 2 ms with warm connections, and a burst of four reads of a view after 31 s of quiet makes 43 HealthyData calls instead of 49, in the same time. F7 was measured with issue #249 (2026-11-27), on a read of a view through the web. nginx opens a new connection to the app-api for every request, in at most 1 ms, so keeping it open gains nothing. The app-api keeps its connections to HealthyData for about 70 s, as HealthyData's `Keep-Alive: timeout=72` asks; it opens new ones only when more calls run at once than before, at 6 to 11 ms each. The cost lay behind HealthyData: its pool closes an idle connection to PostgreSQL after 10 s (`DB_IDLE_TIMEOUT_MS`), so the first read after 10 s of quiet took 66 to 71 ms in HealthyData instead of about 30. The stacks now give HealthyData's pool 10 minutes, and that read takes 33 to 38 ms; a burst of four reads after 31 s of quiet takes 83 to 100 ms instead of 126 to 142. F9 was built with issue #77 (2026-11-28): the reads of a model's content answer an `ETag` of the app-api's release, the model's own triples, and the `access` answered (ADR-0011), and a read that names it answers `304` after one HealthyData call, the read of the model's own triples, which the check of consistency makes first anyway. Through the web, the Layered View answers in 3.3 ms instead of 43.4, for 1 call instead of 10 and no body instead of 30 kB; an answer in full makes as many calls as before.

| # | Workset | Saves | Touches |
| --- | --- | --- | --- |
| F1 | The role of a user on a model is looked up once for requests that arrive together, and kept for 5 to 10 s (decision 4); the instance's own grant writes clear it, as its user writes clear the user, and a clearing also sets aside the lookups under way, whose answers are not kept: a lookup that began before a grant was withdrawn must not bring the old role back for another lifetime (a test withdraws a grant while a lookup is under way) | one call and one round trip per request; 7 calls per burst of reads now | ADR-0016: a grant withdrawn through another instance holds for at most that time, in which every route of the model still answers by the old role. One instance runs today, and its own grant writes clear the role at once. Before a second instance runs, the kept role gets a clearing that the instances share, or F1 falls back to the shared lookup alone |
| F2 | A missed user cache reads the user and the credential at once, and once for requests that arrive together; built without the first part, which made a miss slower (above) | one round trip per miss, not met (above) | none |
| F3 | A request that the client closed ends its HealthyData calls, for reads; not built (above) | the cancelled reads of quick edits, of which phase C left none | reads only |
| F4 | A move into another container reads the two chains and the places at once, and the view once | one call and about three round trips | the order of its errors |
| F5 | The view's references are read beside the descent | one round trip per view read | the call bounds of the read smoke |
| F6 | gzip in nginx for JSON, scripts, and styles | 540 kB to 49 kB for the view of 500 objects; the index script from 599 kB to 157 kB, the other script and the styles estimated alike | none |
| F7 | Connections kept open from nginx to the app-api, and the settings of the agent to HealthyData, after measuring; built as HealthyData's pool of connections to PostgreSQL, where the measurement found the cost (above) | measured: about 35 ms on the first read after 10 s of quiet; nothing on the other two hops | none |
| F8 | The list of models reads the models and the grants at once | one round trip | none |
| F9 | Conditional reads, for the reads after the freshness and on a return to the window. The token is made of the model's own triples and, for every answer that carries `access`, of that `access` as answered: it follows from the role and from the user's level (`apps/app-api/src/access/authorization.ts:73-76`), so a changed level changes the token as a changed grant does. The app-api's revision is in the token too, so that an answer in a new form is never taken for an unchanged one after a release | the body and most calls of an unchanged read | the same blind spot as the present check (ADR-0011); ADR-0016: an answer never keeps an `access` that no longer holds |
| F10 | The first edit after an import: its cause found (0.75 s against 0.12 s), and removed where WebArchi causes it | about 0.6 s on that edit | to be found |

F3 was measured with issue #247 (2026-11-27) and not built, the user's decision of 2026-11-28. Since phase C (C2) the quick edits of S2 close no read: the web reads only once the edits are idle. Across `pnpm measure:drag`, `pnpm measure:view`, and the GUI flows `quick-edits`, `redraw`, and `touch-shell`, the reads that their client closed were 82, mostly searches while the user types, and ending their calls would have saved 84 of 28,487 HealthyData calls (0.3 %). That did not pay for the rule the change asks of every lookup that requests share: to run detached from the read that began it.

F10 was built with issue #76, together with #112 (2026-11-27): the slow edit was the first that the app-api answered since it started, whatever was imported or signed in before, as the serializer of the operation's answer compiled the validators of its union of operations at their first use. The two routes that answer with an operation's result now write it with `JSON.stringify`, and the first edit takes 202 ms instead of 768 ([measurements/performance-first-edit.md](measurements/performance-first-edit.md)).

F4, F5, and F8 were built with issue #248 (2026-11-27). A move into another container reads the destinations' chains, the places taken in them, and the classes of the elements they show beside the objects, and each container once: over HealthyData in memory, a goal moved into another group takes 4 round trips instead of 8, and into the figure of another goal 5 instead of 10. A view reads what each level of its descent refers to beside the next level's search: the Layered View takes 7 round trips instead of 8, for 12 calls instead of 10. The list of models reads the models and the grants at once. On the smoke stack, the reads of Archisurance's views took 21.8 ms in the median instead of 23.7 (30.2 instead of 37.4 at the 95th percentile), and those of the large model 28.8 instead of 35.2; a move into another container took 108 ms instead of 112, as its dry run and commit take most of it.

The write itself gains little here: its four reads take a few milliseconds of its 120. What these worksets lower is the cost of every read, which phase C has made few.

F6 was built with issue #72 (2026-11-27): the view of 500 objects travels as 51,063 bytes instead of 539,662, the main script as 89,451 instead of 289,708, and the workbench's script as 135,933 instead of 547,985 (the web has split its scripts since the analysis). The Open Exchange export followed with #242: the demo model's travels as 15,988 bytes instead of 223,493. The `.archimate` export followed with #264, still a stream of bytes, gzipped on the export's own route: the demo model's travels as 13,823 bytes instead of 110,250.

### 4.8 Phase G: requests to HealthyData

Each is a generic change in another repository with other consumers. It is asked as a request to HealthyData, as `AGENTS.md` says under "Changes to Trilibre": only with the user's approval for each, and after phases B to F are measured (decision 7).

| # | Request | Why |
| --- | --- | --- |
| G1 | A commit that needs no validating dry run before it: the state hash without the dry run's validation, or a commit that takes the expected state another way | the dry run is 51 of a write's 120 ms and a second wait for the validation lock; asked before in [measurements/iteration09-mutations.md](measurements/iteration09-mutations.md) |
| G2 | Several searches in one call that sees one state | the two calls of the read's check, and its repeat after a write, fall away |
| G3 | A search that follows containment to its end | a view in one call instead of one round trip per level |
| G4 | Less waiting for the one validation lock, only in a form that keeps what the lock gives now: the stored graph is valid after every commit, as if the writes had run one after another. Shapes may reach across any boundary an application draws, and HealthyData knows no models, so a lock per model is not that form. To be worked out by HealthyData, for example the reads and the planning of a write outside the lock with the final validation and commit inside it, or a lock on the focus nodes that the incremental validation computes. The least certain of these requests | writes wait for each other for a shorter time; the gain is not known until a form exists |
| G5 | The scan of the small integer table (found in iteration 8, [measurements/iteration08-view-open.md](measurements/iteration08-view-open.md)) | 23 to 29 ms of a search of 500 subjects on the earlier machine |

## 5. Order and what each step leaves

Nothing is carried out before the agent can reach the preview's status and logs (decision 8): A3 needs them, and every rollout is checked there.

1. **A1, A2, and A3,** then **B** as one pull request: the fault of section 3.1 is a defect that loses edits, so it comes first and alone. Rolled out to the preview, and checked there by the user.
2. **A4,** with the numbers of A1 and A3.
3. **C1 to C3,** one pull request: the load per edit. **F6,** small and separate: compression.
4. **D, E, and the rest of F,** as separate worksets beside the next iteration, each with its measurement: the redraw, the engine, and the app-api (F1 to F5, F7, F8, F10; F9 last).
5. **C4 and G:** decided after the phases before them are measured (decisions 5 and 7).

Phases D to F do not depend on each other. Phase C builds on B: a read that is not made cannot arrive at the wrong time, but B is what makes the screen right when one does. Every pull request gets the reviews that `AGENTS.md` asks for, and the full smoke and GUI suites where it changes a flow.

Size, in worksets: A and B together small (3 to 4), C small (2 to 3), D medium (6), E small to medium (5), F medium (10 small ones).

## 6. Decisions (the user, 2026-11-06; the tenth and eleventh on 2026-11-07)

| # | Question | Decided |
| --- | --- | --- |
| 1 | Does a read of a view wait not only during a gesture (2026-10-14) but also while an edit of that view by the same user is under way? | **Yes.** Phase B rests on it; ADR-0008 records it with B4 |
| 2 | Do the panels read again only what an edit can have changed, and when the edits handed over are done instead of after each answer? During a burst of edits the tree and the properties then show the state before it | **Yes, both** (C1 and C2) |
| 3 | The budgets of an edit | **As proposed.** Two hold at once: no change on the screen after a release other than the user's own, and at most one read after a plain move. Two are times, set with the numbers of A1 and A3: the screen settled within 0.5 s of the release for a view of Archisurance on the smoke stack, and a pointer move, with the work it causes wherever that runs, within 4 ms at the 95th percentile in the view of 500 objects; A4 names the machine that the times hold on |
| 4 | Is the role of a user on a model kept for a short time, so that a withdrawn grant holds until it ends, as the user is kept for 30 s? | **Yes, for 5 to 10 s,** beside the lookup shared by requests that arrive together (F1); the value is set within that range with the workset. Confirmed on 2026-11-07 after the review's remark on more than one instance of the app-api: none is planned, and the condition stands with F1 as a note for a future setup |
| 5 | Does the answer of an operation carry what it changed, so that a move needs no read (C4)? | **No** (2026-11-11, after phase C was measured; issue #78): the one read of the view after a move, 53 ms, keeps the budget (the screen settled 0.40 s after the release against 0.5 s), and C4 would move the view's calls into the write and change the operations contract (ADR-0014) for a gain the user does not see |
| 6 | Are drags that wait in the queue merged into one write, which makes them one undo? | **No.** Every drag stays one write and one undo, as in Archi |
| 7 | The requests of phase G to HealthyData | **After phases B to F are measured;** each request still needs the user's approval |
| 8 | When, and in which order beside the other work? | **Once the agent can reach the preview:** the plan is written as if it can, and nothing is carried out before. Then A to C first, with the compression of F6; D, E, and the rest of F as separate worksets beside the next iteration, each with its measurement |
| 9 | How is the preview's baseline (A3) found? | **The agent reads it from the preview's own answers and logs,** without changing its data; planned as if that access exists (decision 8) |
| 10 | When the app-api refuses an edit of a view, or its outcome is not known, are the edits of that view that wait behind it dropped with a message, and a gesture under way ended, instead of sent on a state that never existed (B1)? | **Yes** (2026-11-07). Raised by the review of this plan after the user's first answers |
| 11 | Does an operation carry a key of the client that the app-api remembers, so that an answer that was lost can be asked for again (B5)? | **Weighed after phase B is built** (2026-11-07). Raised by the review of this plan; a change of the operations contract (ADR-0014) |

## 7. Risks

| Risk | Limit |
| --- | --- |
| A read that waits hides a change by someone else for as long as the user's own edits are under way | the edits of a burst end within their write times; a conflicting change still answers `409` and is read at once |
| Dropping the edits behind a failed one (decision 10) loses gestures that the user made | an edit fails seldom (a lost connection, a conflict, a refusal); one message names what was not made; sent on, those edits would store places built on a state that never existed |
| A wrong entry in the table of C1 leaves something stale on the screen | an operation without an entry reads everything; the table starts with the operations of one view; the test over the OpenAPI document; a flow per operation type |
| A kept scene object (D1) shows a figure that should have changed | the objects are kept by the identity of their inputs, which the query's structural sharing gives; equality tests (no image is compared, and the frozen drawings of the notation do not see what the engine keeps) |
| A connection updated in place (D2) keeps an attribute or a text of its old drawing | an attribute that the new drawing lacks is removed, and a node whose text differs in having one is another shape; engine tests of both |
| One update per frame (E1) changes the timing that the GUI flows rely on | the last move is handled before the release; the flows run in the same pull request |
| A role kept for 5 to 10 s (F1) lets a grant that another instance withdrew act for that long | at most 10 s, the user's choice (decision 4); the instance's own grant writes clear it; one instance runs today, and a second one does not run before the instances share that clearing or F1 keeps no role (F1) |
| The numbers of this document are those of a faster machine than the preview's | A3 before the times of the budgets are set (decision 3); every phase is measured again |
| Phase B takes the visible fault away while the load of section 3.2 stays | phase C follows it; `measure:drag` counts the requests |

## 8. Out of scope, deliberately

- A server-side cache of read models: rejected in ADR-0011, and it misses after every edit.
- Push from the server (a change feed, WebSocket) for other users' changes: iteration 21, concurrent work.
- A change of the diagram engine or of the storage of views.
- The heavy writes already accepted over the mutation budget (a duplicate or paste of a view, the import into a model): unchanged by this plan, except through G1.
- Splitting the web's scripts further: the first load is paid once per release, and F6 takes most of its bytes.

## 9. Documents that change with the worksets

- [ADR-0008](adr/0008-diagram-storage.md): the read during the user's own edits (B4). [ADR-0014](adr/0014-operations-api.md): what is read after an operation (C1, C2), and C4 if decided.
- `docs/development-agreements.md` §9: the budgets of an edit (A4). `docs/testing.md`: `pnpm measure:drag` (A1).
- `docs/measurements/`: a report per measured phase.
- GitHub issues of the milestone "Performance plan": the worksets and their status, from the first workset on.
