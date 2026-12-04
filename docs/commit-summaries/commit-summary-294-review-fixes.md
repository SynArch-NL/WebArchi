# Commit summary: the review fixes of the entry-point limits (#294)

## Scope

The first review of pull request #356 (issue #294, `commit-summary-294-entry-point-limits.md`): the agent's own review by three reviewers (correctness; security and tests; documents and rules), each finding then checked by a refuter. Twenty candidates, of which two were refuted and eighteen hold: one P1, nine P2, eight P3. This commit fixes twelve of them. For four more it corrects what the pull request wrote down, while the defect itself is the same on `main`, outside the four items of the issue, and has an issue of its own. Two are the same on `main` and outside the issue, and are only linked to their issue.

Two fixes change behaviour beyond what the findings named, both in Generate View: the layout runs in a process of its own instead of a worker thread, and a layout has two new refusals, `LayoutOutOfMemory` and `LayoutBusy`.

## The findings and what changed

### The image of a view

- **The bound on the image's bytes did not bound the document (P1).** An image that several objects show was counted once and written once per object: one image of 2 MiB on 40 image objects passed as 2 MiB and answered 106.7 MiB, and on 210 objects `500`. `apps/app-api/src/models/view-image.ts` now counts the bytes again from the scene, once for every figure that draws the image, before the document is written, and refuses beyond 16 MiB with `422` `ViewTooLarge`; the count while reading, each image once, stays, and holds what is read. `packages/notation/src/draw.ts` has `sceneImageUses`, how often the figures of a scene draw each image, of which `sceneImageHrefs` is the keys. The message of the refusal says that an image counts for every object that shows it. The recorded number is corrected: 16 MiB as base64 is 21.3 MiB, not 21.4 (the constant's comment, ADR-0011).
  - **Chosen:** count an image for every object that shows it. The document stays as it was for every view that is drawn, byte for byte, so no client and no comparison of drawings is touched.
  - **Not chosen:** write an image into the document once and refer to it from every object (it would draw a view that shows one large image on many objects, but it changes the structure of the document for every client that reads it, and the figures draw an image at their own size and clip, which a reference has to carry too).
  - **What it costs:** a view that shows one large image on many objects, such as a logo of 1 MiB on 17 elements, is refused where it was drawn before the bound. The web's own export in the browser is not touched.
- **The test of the image's bytes could not fail for "reads no more" (P2).** It showed 17 images of 1 MiB, so the read that passed the bound was the last one. It now shows 40 images of 2 MiB with a latency per call: the ninth read passes the bound while eleven are under way and twenty wait, and the test holds the image reads to those that passed the bound and those under way, with none after the answer.

### Generate View

- **A layout that waited was started with what was left of its budget, and refused with the wrong advice (P2).** `apps/app-api/src/models/layout.ts`: the budget of 5 s counts from the moment the layout process begins the layout. The process says when it has loaded ELK, so neither the wait nor the start of a process takes from the budget. The wait has a bound of its own, `LAYOUT_WAIT_MS`, 10 s from the moment the layout is asked for until it begins; a layout that is not begun in that time answers `503` `LayoutBusy`, which says that it waited behind other layouts and to generate the view again, without the advice to take fewer elements. A process that is stopped is replaced at once.
  - **Chosen:** a budget from the layout's own start, and a bound on the wait in time, twice the budget, so that a layout behind one that runs out its budget is still made.
  - **Not chosen:** a bound on the number of layouts that wait (how long they take is not known when a layout is asked for, so a number refuses layouts that would have been made within a second, or admits ones that wait for most of a minute). A budget that keeps counting the wait, with a layout that is out of time not started (the refusal for a layout that never ran would still be the one of a view that is too large).
  - **Not part of it:** a share per caller. One caller's layouts still delay the others' by their own duration, and beyond the wait the others are refused as busy; ADR-0014 records it with its measurement. It is a known limit, not planned work.
- **The layout had no memory limit, and running out of memory answered `500` (P3).** The layout has a limit of 512 MiB, `LAYOUT_MEMORY_MB`, and running out of it answers `503` `LayoutOutOfMemory`, with the numbers of the view and the advice to take fewer elements. **To hold that limit, the layout moved from a worker thread to a process of its own** (`layout.ts`, `layout-worker.ts`): the limit is the heap of that process (`--max-old-space-size`).
  - **Chosen:** a process of its own. It ends alone when it runs out of memory, is stopped by a signal, and keeps the layout's memory out of the app-api's process.
  - **Not chosen:** a limit on the worker thread (`resourceLimits`), which the finding proposed. Measured: a thread that reaches its limit can end the whole process, with every request and event stream. With a limit of 64 MiB, a thread that had made one layout and ran out of memory on its next ended the process in 8 of 10 runs; with 128 to 512 MiB the thread ended alone in 30 of 30 such runs and in 36 of 36 on a fresh thread, but in a series of seven layouts at 256 MiB the process ended once. A refusal that sometimes ends the app-api is worse than the `500` it replaces. Leaving the thread without a limit and only answering its end by memory as a refusal (the engine's default limit, some gigabytes, would stay the bound, with the same risk at that limit).
  - **What it costs:** a second Node process beside the app-api while layouts are made, started at the first layout (0.2 s, as the thread took) and kept. A layout that runs at the moment the app-api's process is killed, where it cannot stop the layout process, runs on to its end before its process ends.
- **One layout at a time was tested nowhere (P2).** `apps/app-api/test/layout.test.ts`: a layout of two objects behind a running one, with less time to wait than the first still runs, is refused as busy; with a process per layout it is made.
- **No test or generated file held the budget (P3).** The sentence of the contract (`operations-contract.ts`) is built from the three constants, so the generated OpenAPI document follows them and `pnpm generate:check` fails for a change; a test holds the three numbers that the documents record.

### What the documents said

- **The list of error statuses** in the development agreements (§7) has `422` `ViewTooLarge` and `503` `LayoutTimeout`, `LayoutOutOfMemory`, and `LayoutBusy` (P2).
- **The ADR index** has one row for the limits of the entry points, in the second table after "The mutation budget", which links ADR-0010, ADR-0014, ADR-0011, and ADR-0007 (P2).
- **`docs/testing.md`:** `calls-at-once.test.ts` tests the reads of an edit, and the image's 12 calls are tested in `view-image.test.ts`; the 12 hold for the reads of the images, after the reads of the view and the model, each with their own (P3).
- **The table of measured layouts** in ADR-0014: the relationships of the three chains are all relationships of the graph, 99 of the chain with 201 more, 199 with 201, and 499 with 501; the description said "as many again" for all three (P3). The first commit summary had the same sentence and is corrected there.
- **`ArchiveTooLarge`** is refused before the entry that passes the limit is unpacked, not before anything is unpacked (`packages/archimate-io/src/issues.ts`, P3).
- **The unpack limit bounds bytes, not time (P2, the wording).** The comment of `unpackedSizeOf`, the option's comment in `read.ts` and `template.ts`, ADR-0010, ADR-0007, and the name of the test in `read.test.ts` no longer say that an entry's declaration bounds what the entry costs.
- **The cost of an operation over many objects (P2, the wording).** ADR-0014 names the three operations whose time grows with the square of their items, with the review's measurements.
- **"Every array of a request has a `maxItems`" (P3, the wording).** ADR-0014, ADR-0010, `docs/testing.md`, and the comment of `MAX_OPERATION_ITEMS` say "every array that the contract describes", and name the arrays inside the objects of the model that an operation carries, and the keys of its records, as bounded by the body alone.
- **The limit of 100,000 items against a raised capacity budget (P3).** The comment, ADR-0010, and ADR-0014 say that the number is argued from the default budget and holds up to about 500,000 triples.
- **The known limitations of the first commit summary linked no issue (P2).** They are linked below, and from the ADRs that record the limits; ADR-0007's "noted on issue #294" is a link to #360.
- **The first commit summary** said that each test fails without its change, which did not hold for the two tests above; that sentence is corrected there.

### Findings not fixed here

The same on `main`, and outside the four items of issue #294: no code changes for them in this pull request. Each is recorded where its limit is recorded, with the issue that takes it up.

- **An entry that declares fewer bytes than its stream inflates to is inflated to the end (P2):** [#358](https://github.com/SynArch-NL/WebArchi/issues/358). The pull request's own wording about it is corrected (above).
- **The number of entries of an archive has no bound (P2):** [#358](https://github.com/SynArch-NL/WebArchi/issues/358).
- **`duplicate`, `addComponents`, and `restore` grow with the square of their items (P2):** [#359](https://github.com/SynArch-NL/WebArchi/issues/359). The record is corrected (above).
- **A `delete` takes the same target any number of times (P3):** [#359](https://github.com/SynArch-NL/WebArchi/issues/359).
- **The arrays inside carried objects, the keys of records, and the limit of items against a raised budget (P3):** the bound itself is [#359](https://github.com/SynArch-NL/WebArchi/issues/359); the wording is corrected (above).

## Tests

- `apps/app-api/test/view-image.test.ts`: one image of 1 MiB on 16 image objects is drawn, a document of 22.4 MB with 16 `image` elements, and on 17 objects refused with `422` in an answer of less than a kilobyte; 40 images of 2 MiB are refused with at most 20 image reads and none after the answer. `packages/notation/test/images.test.ts`: `sceneImageUses` counts an image as often as the document holds it.
- `apps/app-api/test/layout.test.ts`: a layout behind one that runs out its budget is made, with a budget of its own; a layout behind a running one is refused as busy when its wait ends; a layout that takes more than its memory is refused and the next one made; the three numbers.
- `apps/app-api/test/generate-view.test.ts`: through the route, a model of 200 actors in a chain with a memory of 64 MiB answers `503` `LayoutOutOfMemory` and writes nothing, and the next view is generated; a view whose layout waits behind another answers `503` `LayoutBusy`, and is generated once the other has ended. `apps/app-api/test/slow-layout.ts` holds the slow graph, as a graph and as a model.
- `tests/integration/smoke-suite.mjs`: a model of 500 actors in a chain is imported, its generated view answers `503` `LayoutOutOfMemory` or, on a slow machine, `LayoutTimeout`, and the next view is laid out, by the layout process in the app-api's container.

Each fails without its change. Tried: the bytes counted once per image (the test of 17 objects answers `200`); the reads that wait started after the refusal (67 calls where 53 had been made at the answer); the budget counted from the moment the layout is asked for (the layout behind a stopped one is refused); a process per layout without a queue (the layout that should wait is made); no memory limit (the slow graph is made after 6.5 s); the end by memory not recognised (a plain error, `500` through the route).

## How the numbers were measured

With the real `layeredLayout` in one process on the development machine, which other work shared at the time (a load of 2.5 to 4.7 on 16 processors), so the times vary by some tenths of a second between runs; no test holds a layout to a time that load can break.

- **Memory.** The graphs of ADR-0014's table in a layout process with a heap limit of 256 and of 512 MiB, without the budget of time. With 512 MiB each graph that finishes within 5 s was made as fast as without a limit (1,000 objects with 2,000 relationships at random: 4.0 to 4.3 s, at a peak of 0.4 GiB resident for the layout process); with 256 MiB the layout of 500 objects with 2,000 slowed from 4.8 s to 6.4 s and the chain of 200 ended by its memory. With 512 MiB the chains of 500 and of 1,000 objects ended by their memory after 2.1 to 2.6 s, the layout process at 0.7 GiB resident at its peak and the measuring process at 75 MiB.
- **A thread with a limit.** The layout in a worker thread with `resourceLimits`, one process per run, counting whether the thread ended alone or the process ended: the numbers above.
- **The queue.** With the default limits: after a layout that ran out its 5 s, layouts of two objects asked 0, 0.1, 0.2, 0.3, and 0.5 s after it were made 5.3 to 4.8 s after they were asked for; a layout of two objects every 100 ms for 10 s behind one heavy layout: 99 of 99 made, the longest after 2.2 s; one caller asking a slow layout every second for 14 s, with a layout of two objects at 3, 5.5, 8, 10.5, and 13 s: one made after 10.1 s and four refused as busy after 10 s, and of the caller's own fifteen five stopped at their budget and ten refused as busy.
- **The start of a layout process:** 0.2 s to the first layout; 7 ms for a layout of two objects after it; the longest gap of a timer of 10 ms on the thread of the requests during a stopped layout: 10 ms.

Archi sources: none ported.

## Validation

- `pnpm check` passed, after the last change to code: the generator check, typecheck, lint, formatting, the documents check, the architecture rules, 3534 unit tests with 2 skipped, and the 20 performance tests. The documents and this summary were written after it; `pnpm exec prettier --check` on the changed files, `pnpm docs:check`, and `git diff --check` passed after them.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 161 of 161 steps, the new step with `LayoutOutOfMemory` after 1.6 s. The GUI flows `generate-view.spec.ts`, `import-model.spec.ts`, `import-results.spec.ts`, `templates.spec.ts`, and `library.spec.ts` passed (17 tests).
- Not run: the other GUI flows, which CI runs on the pull request; `pnpm compare:archi`, as no drawing changed (the image of a view that is drawn is byte for byte what it was); the preview, which is updated after the merge. The branch does not hold `main` of after pull request #349 yet.

## Known limitations and follow-up

Of this round:

- **No share per caller in the layouts** (above; recorded in ADR-0014 as a known limit).
- **A view that shows one large image on many objects is refused**, where writing the image once would draw it (above; recorded in ADR-0011).

Of the first commit summary, which linked no issue:

- Reading and unpacking run on the thread of the requests; an entry is inflated beyond what it declares; the number of entries has no bound: [#358](https://github.com/SynArch-NL/WebArchi/issues/358).
- An operation over many objects costs time with their number, and three operations with its square; a delete with a target named many times; the arrays inside carried objects and the keys of records; the limit of items against a raised capacity budget: [#359](https://github.com/SynArch-NL/WebArchi/issues/359).
- The depth that many flat operations build up in a stored model, and the answer for an exchange file that nests too deep: [#360](https://github.com/SynArch-NL/WebArchi/issues/360).
- A restore without targets answers `500`: [#361](https://github.com/SynArch-NL/WebArchi/issues/361).
