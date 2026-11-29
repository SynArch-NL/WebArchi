# The preview's baseline of edits: the measurement of the performance plan (A3)

The performance plan ([performance-plan.md](../performance-plan.md), workset A3, decision 9) holds the later phases to the numbers of a real stack: the durations and HealthyData calls of writes and of the reads of a view on the preview. This report reads them from the preview's own logs after the user edited a model there on 2026-11-11, beside the numbers of the smoke stack in [performance-drag.md](performance-drag.md) (A1). The counts of HealthyData calls come from the preview's own answers, read by the user in the browser the same day, one write and one read of the view. The budgets of an edit (A4) come with issue #70.

## Setup

- **The stack:** `webarchi-preview`, running the content of `main` at the merge of pull request #110 (its app-api reports `c8d12b1`, the head of that pull request, with the same tree), HealthyData `main` `5cd8efb`, the install variant `empty` with a model that the user imported. The preview runs the fix of issue #69, so the fault of the plan's section 3.1 did not show during these edits.
- **The host:** the preview and the measurement in [performance-drag.md](performance-drag.md) ran on the same host, so the server's times of the two reports compare directly. The clients are the user's own browsers on the local network, which the server's logs do not time.
- **The edits:** 43 edits by the user within three and a half minutes, 26 from a desktop browser and 17 from a phone's by nginx's log of the browser family, both over HTTP/2 to nginx: 40 edits that replaced 4 to 7 triples each, such as a move (27 replaced 5), and 3 that added or removed objects (19 triples added and 3 removed, 23 and 7, 7 and 23). The edits came quickly: 36 of the 42 intervals between consecutive edits were under 2 s (median 544 ms, the shortest 179 ms).
- **The reading:** the logs of the three containers. The app-api logs every request as it comes in and as it completes, with its duration (`responseTime`), joined by the request's id; HealthyData's audit line of every transaction carries its duration (`durationMs`), the triples inserted and deleted, and whether it was the dry run; nginx logs the bytes of every answer and the client's browser family. The number of triples was 19,471 before and after the reading, which changed nothing.

### What the logs do and do not hold

The app-api logs the duration of a request but not its HealthyData calls: those are in the `Server-Timing` header of its answer, which the browser receives and nginx did not log then. Since issue #113 it does: `docs/testing.md`, "A running stack's log", reads a baseline from nginx's log alone. HealthyData's audit lines hold its transactions (the dry run and the commit of a write) but not its reads. The agent holds no session on the preview and made no request of its own: a user of its own would be data on the preview, which the issue keeps unchanged. So the durations of writes and reads below are the preview's own, and the two transactions of every write are confirmed by HealthyData's audit; the counts of HealthyData calls per request were in no log then. The user read them from the `Server-Timing` header in the browser's developer tools, for one write and the read of the view after it (the table under the reads). For comparison, the smoke stack at the same revision ([performance-drag.md](performance-drag.md)) counted 6 for a write (the grant lookup, three reads, the dry run, and the commit), two more for the request that meets the user's expired credential cache, once per 30 s ([performance-plan.md](../performance-plan.md), section 2), and 11 for the read of the Layered View; a view's read takes one call per level of nesting and more for its references and label expressions, so views differ.

## Results

**A write** (`POST …/operations`, 43 samples, all answered `200`):

| | Median | 90th percentile | Smallest | Largest |
| --- | ---: | ---: | ---: | ---: |
| The write in the app-api | 110 ms | 155 ms | 97 ms | 788 ms |
| Its dry run in HealthyData | 42 ms | 48 ms | 38 ms | 106 ms |
| Its commit in HealthyData | 54 ms | 62 ms | 45 ms | 76 ms |
| Dry run and commit together | 96 ms | 115 ms | 87 ms | 163 ms |

The other 14 ms of a median write are the grant lookup, the three reads before the dry run, and the app-api's own work. The largest write was the first of the session: 788 ms, of which its dry run and commit took 102 ms; the second took 182 ms and the rest 97 to 246 ms, but for one of 385 ms. Where the first write's time went, the logs do not show, as HealthyData's reads are not audited; the analysis saw a slow first edit after an import too ([performance-plan.md](../performance-plan.md), section 2). Issue #112 looks for the cause.

**The reads after a write,** the seven of [performance-drag.md](performance-drag.md) (medians; the number of samples; the answer's size from nginx):

| Read | Median | 90th percentile | Samples | Answer |
| --- | ---: | ---: | ---: | ---: |
| The model | 14 ms | 51 ms | 46 | 1.3 kB |
| The top folders of the tree | 75 ms | 97 ms | 46 | 1.7 kB |
| The view | 90 ms | 101 ms | 46 | 7.5 to 11.5 kB |
| The open folder of the tree | 65 ms | 84 ms | 45 | 1.0 kB |
| The concept of the selection | 68 ms | 79 ms | 47 | 0.3 kB |
| Its relations | 77 ms | 90 ms | 48 | 0.6 kB |
| The views that use it | 78 ms | 93 ms | 47 | 0.2 kB |

A lone edit was followed by 7 `GET` requests, as on the smoke stack; where a second edit followed within the first one's reads, up to 14.

**The preview's own counts of HealthyData calls,** from the `Server-Timing` header of one write and the read of the view after it, read by the user in the browser's developer tools on 2026-11-11 (one sample each):

| | HealthyData calls | In HealthyData | In the app-api, all told |
| --- | ---: | ---: | ---: |
| The write | 8 | 124 ms | 132 ms |
| The read of the view | 8 | 113 ms | 114 ms |

The write's 8 calls are the 6 of a write and the 2 of the credential cache, which this write met; the view's 8 are 3 fewer than the Layered View's 11: a view's read takes one call per level of nesting and more for its references and label expressions, and which of those this view has fewer of was not established. Nearly all of the app-api's time is HealthyData's: 8 ms of the write's and 1 ms of the read's are its own; the way to the browser and back is not in these numbers (the window's second row has it).

**The window of the plan's section 3.1,** from the start of a write to the end of the read of the view after it, 43 samples:

| | Median | 90th percentile | Smallest | Largest |
| --- | ---: | ---: | ---: | ---: |
| The write, from its start to its end | 110 ms | 155 ms | 97 ms | 788 ms |
| From the write's end to the start of the view's read | 40 ms | 133 ms | 22 ms | 285 ms |
| The view's read, from its start to its end | 90 ms | 101 ms | 31 ms | 136 ms |
| From the write's start to the end of the view's read | 253 ms | 410 ms | 212 ms | 1,043 ms |

The second row is the browser's time: the answer's way to the client, the client's work on it, and the request's way back. Before issue #69, an edit released inside this window ended with the screen showing the read of the edit before it (the plan's section 3.1). In this session 7 of the 42 next edits started before the view's read of the edit before them had ended, 4 of them within 253 ms of the write before them: about one quick edit in six would have jumped back on the code before #69.

## Against the smoke stack

The server's times of the preview are those of the smoke stack in [performance-drag.md](performance-drag.md) within the spread of the samples: a write of 110 ms against 122 ms (its dry run 42 ms against 51, its commit 54 against 63), seven reads after an edit, and a window of a quarter of a second. The two windows span almost the same: the smoke stack's 267 ms runs from the release and the preview's 253 ms from the write's start, but on the smoke stack the write started at the release and the view's read right after the write's answer (122 ms of write and 138 ms of read leave 7 ms for both), where the preview's 40 ms between the write's end and the read's start are the way to the user's browser and back. The read of the view took 90 ms against 138 ms, on other views: their answers were 7.5 to 11.5 kB, where the Layered View of Archisurance (37 objects, 28 connections) answers with more, by the 540 kB that the view of 500 objects and 599 connections answered with in that report, about half a kilobyte per object or connection. The smoke stack's numbers may therefore stand in for the preview's on this host; an installation on a slower host or behind a wider network adds to the second row of the window, which only the browser can time.

## Limitations

- The counts of HealthyData calls are one sample each, read by hand: nginx did not log the `Server-Timing` header then, HealthyData audits no reads, and the agent made no request of its own. Since issue #113 nginx logs it, with every request's time (`docs/testing.md`, "A running stack's log"), so a baseline taken now has the counts of every request.
- The server's logs do not hold the client's side: the time from the release to the write, the network, and the redraw. `pnpm measure:drag` times those on the smoke stack; on the preview they are the user's experience.
- nginx's log tells the browser family of every request, which gives the counts of the setup, but it held no time then, and the app-api's log holds no client, so the durations of the phone's writes and the desktop's are not told apart here; the server's work does not depend on the client.
- One session of 43 edits in a few small views of one model. The view of 500 objects of the smoke measurement has no counterpart on the preview.
