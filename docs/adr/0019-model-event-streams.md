# 0019. An event stream per open model

- Status: Accepted
- Date: 2026-11-17
- Amended: 2026-12-05 (issue #383): what a stream tells while it checks the caller's access, `deleted` included ("What a stream tells during a check"); 2026-12-26 (issue #580): the last change is also compared when the open model is answered after a failed read; 2026-12-29 (issue #586): what the last change of a `hello` is compared with, and `access` when the app-api stops during a check; 2026-12-30 (issue #656): the reads of a model name the last change that their answer holds, and the first reads of a model that opens are compared by it

## Context

Two users who work on the same model do not see each other's changes (issue #145). A user's open view, model tree, and properties are read again only after the 60 s of freshness (`FRESH_FOR_MS`), on a return to the window, on a reload, or after their own edit. That edit then often meets `409 ConflictingChange` ([ADR-0014](0014-operations-api.md)). The development plan lists "change notifications to open sessions (SSE)" under iteration 21. The performance plan set push from the server aside for that iteration.

Earlier decisions frame it:

- [ADR-0011](0011-read-models-over-healthydata.md): the read models are read over HealthyData, without a cache. GET routes have no side effects (`AGENTS.md`).
- [ADR-0014](0014-operations-api.md): every edit is one operation, with versions per object and the model's last change (who, when, which operation).
- [ADR-0016](0016-end-user-authentication-and-https.md): every route declares what it needs, and its enforcement fails closed. Sessions are stateless and signed. Grants give the roles per model.
- The web reads again only what an edit can have changed, once the user's own edits and gestures leave the reads free (`readsChangedBy` of `packages/editing`; performance plan, phase C).
- The app-api is the only writer of models (`AGENTS.md`), and one app-api process serves a stack.

## Options

1. **The channel:**
   - (a) the web asks for a cheap token of the model every few seconds;
   - (b) Server-Sent Events, one stream per open model;
   - (c) a WebSocket.
2. **What an event carries:**
   - (a) the changed content;
   - (b) what changed, never content: the client reads it through the read routes.
3. **Where the changes meet:** in the app-api's memory, or in a shared channel, such as PostgreSQL's `LISTEN`/`NOTIFY` or a broker.
4. **The tab that made a change:**
   - (a) it hears of it too, and reads again;
   - (b) it names its stream on the write, and the app-api leaves that stream out.

## Decision

1. **(b), Server-Sent Events:** `GET /api/models/:modelId/events`, declared `{ model: 'reader' }` like the model's other reads.
   - It passes the web's nginx, HTTP/2, and the session cookie as a GET does. The browser connects again by itself.
   - The communication is one-way: the writes stay with the operations route.
   - (a) adds a read per open tab every few seconds and still comes late. (c) needs a second protocol through every proxy for nothing that SSE cannot do.
2. **(b), what changed, never content.**
   - `hello` opens the stream. It carries the stream's ID and the model's last change.
   - `change` carries an operation's last change and the types of its parts.
   - `access` says that the caller's grant changed. `deleted` says that the model is gone.
   - The web reads again what the types can have changed: `readsChangedByTypes`, the table of the user's own edits. A decision that depends on the operation's target takes everything but the images, and every view is read, as the view of the edit is not known. The reads wait while the user's own edits or gestures hold them, so an edit under way keeps its place.
   - Content in an event would duplicate the read models and their access rules.
3. **In the app-api's memory** (`models/changes.ts`).
   - Three places announce committed writes: the model editor (operations, imports into a model, deletions), the grant store (grants given, changed, or taken away), and the template service (the deletion of a template's model).
   - A dry run and an operation that changes nothing are no change.
   - A shared channel is needed only once a stack runs more than one app-api process.
4. **(b), the tab names its stream:** a write with `x-webarchi-stream: <ID>` is not told to that stream.
   - The tab already reads what its own edit changed, after its answer.
   - The ID is 128 random bits from the stream's `hello`. Knowing another tab's ID only keeps that tab from hearing one change.

With these:

- **The stream ends** when the model is deleted, and when the app-api stops.
- **It also ends when the caller may no longer read the model.** This is checked at once on a change of the caller's grant, and every 60 s otherwise: the session's expiry, the user's state and credential version, and the grant. A check that fails, or cannot be made, ends the stream (fail closed).
- **What a stream tells during a check** (issues #323 and #383). A `change` or a `deleted` heard while a check runs is held. A check asked for while one runs, by another change of the grant or by the periodic check, follows it, and what is held waits for it too: the first check's read may predate that change of the grant. Only when the last of these checks passes is it told: one `access` when a change of the grant asked for one of them, then what is held in its order; a held `deleted` is told, and ends the stream, only then. A check that answers no, or fails, drops all of it: the stream ends with `access` alone, also for a model that was deleted meanwhile, as a caller who may no longer read it learns nothing of it, its deletion included, which a read would answer with `403` too. The changes heard while the stream opens are told after `hello` only once a check that began after the last change of the grant heard has passed. So a caller hears nothing of the model from when the app-api announces that its grant was taken away, also while a check was already under way (the announcement follows the removal's commit, so a change committed just after the removal can be told before it); under grant changes that keep coming, what is held waits for them.
- **When the app-api stops during a check** (issue #586), the stream ends with `access` too, as what is held is dropped. It does so whether anything is held or not: a caller who lost the grant does not learn that the model was changed.
- **Opening the stream listens first, then reads the model's own triples once** for the last change, and checks the caller's access once more, as a grant can be taken away after the route's authorization. It writes nothing. What comes while it opens is told after `hello`. A comment line every 25 s keeps it alive through proxies with idle timeouts. `X-Accel-Buffering: no` keeps nginx from buffering it.
- **At most 32 streams per user;** one more answers `429 TooManyStreams`.
- **After a lost connection or a refusal,** the web connects again. The browser does so after `retry` (3 s); the web retries a refusal from 5 s, doubling to 60 s. It compares the `lastChange` of the new `hello` with the last change that it knows. When they differ, changes were missed, and it reads everything again. When they are equal after a reconnection, it reads the model's `access` again.
- **The last change that the web knows** (issue #586) is one of which it has read what it and every change before it changed, or has it read again (`apps/web/src/editing/knownChange.ts`). A change becomes known in three ways only:
  - the stream tells of it;
  - it is an own edit, answered while the stream that it named is still open, as that stream told of the changes before it. When the stream tells `access`, the own edits since the last change that it told are not known any more: it held changes back during that check, and drops them if it ends;
  - it is compared with the one known, and everything is read again when it is another one: at a `hello`; at the first reads of a model as it opens (below); and at the first answer after a read of the model that failed (issue #580), as the stream may open only later.
- **The first reads of a model that opens** (issue #656) are made beside one another, before the tab knows any change, so someone else's change can come between them. Every conditional read of a model ([ADR-0011](0011-read-models-over-healthydata.md)) names the last change that its answer holds, in the header `x-webarchi-last-change`: the `LastChange` as JSON, or `null` for a model that was never changed. That change and every change before it are in the answer, also in one that says that an object of the model is not there.
  - The first answer makes its change known. A read that began before that has to hold the same one. When it holds another than that one and than the one known by then, everything is read again at once, before the stream opens or after it.
  - A read that begins later holds what is known at least, so it is not compared: a second view, a folder, or the properties, also while the stream is not open yet. What it holds beyond that, the stream tells, or the next `hello` finds.
  - A model that nobody changes is read once, as before. An own edit that is known is not taken for a change that was missed.
  - The app-api takes the header from the model's own triples that the check of the read asks for, so it costs no call. The validation has its last change in the body, and the Validator compares that itself.
  - **Not chosen: the last change in the body of every read.** It changes the contract of seventeen routes for what one header says of all.
  - **Not chosen: the web compares the time of the last change with that of its reads.** An edit takes its time before it is stored, and the clocks differ, so a change would be missed or suspected without a reason.
  - **Not chosen: the first reads one after the other,** the model first. Every opening would wait longer.
- **An own edit that is answered after a read of the model failed puts all of this in doubt** (issue #607), until an answer that came after that failure is compared. The storage is in trouble then, and may have stored a change without an answer for the app-api, which no stream tells. From that edit on nothing becomes known until the next comparison, which has everything read again.
- **A last change that reaches the web in another way says nothing of the changes before it,** so it is not known, and the next `hello` finds what was missed. That is one that comes with a read of the model alone, as at a refusal of the stream, on a return to the window, or by a panel; and that of an own edit made while the stream was away. After such an edit everything is read again once, also when nothing was missed.
  - **What is known stays while the model is closed,** for as long as the web keeps what it read of the model: that shows when the model opens again, and no stream told of the changes meanwhile.
  - **Not chosen: comparing every read of the model while the stream is away.** It shows what was missed up to a minute earlier, but has everything read again after each own edit made in that time.
  - **Not chosen: the change before it in the answer of an operation.** It would tell exactly whether an own edit hides one of someone else, but adds to the contract of [ADR-0014](0014-operations-api.md) what spares one read after a lost connection.
- **What the web still misses:**
  - a change that an open stream did not tell, when a later one becomes known after it: one held back during a check as the connection broke, which no `access` tells, or one stored without an answer for the app-api.
- **A refused stream reads the model again,** so a session or a grant that ended shows as on any read. A `deleted` stream sends the user back to the library with "<model> was deleted."

## Consequences

- **A proxy in front of the web must pass `text/event-stream` unbuffered and uncompressed,** and must not end a connection that is idle for less than 25 s. This holds for the web's nginx and for a host's proxy in front of a published web. Compression of the web's responses ([#72](https://github.com/SynArch-NL/WebArchi/issues/72)) must leave out `text/event-stream`.
- **Each open tab holds one connection to the app-api** through nginx. HTTP/2 to the browser keeps it from taking one of the browser's six HTTP/1.1 connections per origin.
- **What the stream does not cover:**
  - changes written outside the app-api, such as the semantic installation at a stack update;
  - a change that is stored while the storage's answer to the app-api is lost: its write is answered `503`, and nobody is told;
  - a level changed or a user disabled, until the next check, at most 60 s, as these are no change of a grant;
  - the library's list of models.
- **Iteration 21 keeps the rest** ([#100](https://github.com/SynArch-NL/WebArchi/issues/100)): who else is working, conflicts resolved in the UI, and model history.
- **A second app-api process** needs a shared channel in place of the memory. The route and its messages stay as they are.
