# Commit summary: the review fixes of what a view shows after an Undo or a Redo (#566, #585)

Refs #566 and #585. The review of pull request #597 at `51914eb`: a full review by angle (the order of edits and steps; the scene and the shells; tests and documents), after which another reviewer tried to refute each finding. 20 findings held, with eight more that were the same as one of them, and no candidate was refuted. 11 are about behaviour, and nine about tests and texts.

## Scope

18 findings are fixed in code, tests, or texts. Two are limitations that ADR-0014 names now: order-3, which is issue #599, and scene-4, which needs no code. `main` is merged in twice, the second time with pull request #589, whose new call of `AddedObjects` has the name that this branch gave it.

## Changes of behaviour

- **An Undo or a Redo takes its turn behind the edits that the view has not handed over yet** (order-4), as Archi's command stack holds the commands in the order asked for. A drag that waits for the answer of a deletion is undone by the first Undo, and the deletion by the second. Before, both Undos overtook the drag, which was then stored at a wrong place without a word. While such an Undo waits, a gesture that is built on the scene is not made, with the notice that was there for it already.
- **After an Undo that turns out to be of another edit than expected, the view takes back what it showed of the steps behind it too** (order-1), so a second Undo is shown on the right scene.
- **An edit of the view that shows nothing at once has a scene to go back to as well,** such as a painted format or a new object. When it is refused, a drag behind it goes back with it at once. Before, that drag stayed on the screen until the next read, on `main` too. Found while order-1 was fixed.
- **A drag under way is never part of the scene that a refusal goes back to** (order-7), at a step and at a reconnect.
- **A read ends the following of a version** (order-2). A version follows from the content, so an object can get one again that an own edit replaced. When a read of the view that began after that edit shows the version, an edit built on it expects it. Before, every edit of the object was refused until the workbench was opened again. It holds for a lost answer of an own edit too, which the first commit summary named as a limitation; that sentence is gone.
- **The Undo of an Order ▸ or a Delete from View (keep children) that was made on the view as stored puts back what was sent** (scene-1), and not what the screen showed of it. So a new object that the screen lacked goes back into its container, can be dragged at once, and stays on the screen at a Redo.
- **What a gesture reads before its edit is known, it reads after the steps under way** (scene-2, scene-3): the ends of a relationship to turn, and the relationships for ARM's question. The comparable places do the same: a drop from the model tree, a connection drawn, the Magic Connector, the touch shell's `⊕`, and the versions for Delete from Model in a view. A nesting whose Undo is refused meanwhile asks nothing.
- **The read after an Undo does not take the selection back** from what the user selected elsewhere since, nor the text that is typed there (order-5). The touch shell needs no change: it keeps the IDs of the engine's selection and looks the rest up in each read.
- **The history keeps no operation and no scene** (order-6). It knows an edit by a key of its own, and keeps of what a view showed only what the edit changed. Ten images of 8 MiB in the history leave 16 MiB in use, as on `main`, where they left 122 MiB before this round.

## Choices

- **When an Undo waits. Chosen:** behind every edit of the view that is not handed over yet, at the cost of a gesture that is not made while it waits. **Not chosen:** letting it overtake and not following the versions for the edits asked for before it. That gives the refusal of `main` back in one case, but not after Delete from View (keep children) and a drag, which is stored at a wrong place on `main` too.
  - With nothing waiting, an Undo goes out as before: 2.2 ms from the key to the app-api in the test workbench, on both sides of this round (medians of three runs of 100).
- **Which part of #567 this settles.** Undo and Redo behind a drag that waits for a deletion, and behind any edit of the view that is prepared in turn. It stays open for the direct edits (the Properties, the model tree) and for a gesture that holds a place before its edit is known, such as a connection drawn that still reads or asks.
- **What a step keeps for the next one. Chosen:** what it changed on the screen, unless the edit as sent knows more: then that stays. **Not chosen:** always what the screen shows, which forgets the objects that the screen lacked; and never, which forgets the connections of a new relationship that only a read brings.

## Tests

- **`apps/web/test/afterUndo.test.tsx`** (80 tests): for each finding of behaviour that is fixed a test that fails on the code from before this round. They are 13 in this file and six in `views.test.tsx`; order-6 has its own in the editing package and in `historySteps.test.ts`. The test that held the overtaking (order-4) is replaced by two that hold Archi's order, as the behaviour is the other one now; a new one holds what an Order ▸ goes back to when it is refused behind an Undo that waited.
- **The rules that no test held** (tests-docs-3, -5, -6): moves by the keys at a refused Undo and at a mistaken one, an Undo behind a refused own edit, an Undo with nothing to undo, also for a second open view, and a drag that goes on over the Undo of a format; seven gestures that are not made while an Undo waits, one for each way in; and the Undo of a reconnect and of a turn, shown at once.
- **The helpers wait for a state** (tests-docs-1, -14). `storedUnread` waits until the edit is answered and the read after it has begun, and holds every read of the view from then on; it asks the query client whether the view is stale, and not whether some read began. `storedAndRead` asks the same, so the answer of the model's own read plays no part any more. A gesture that reads the view itself is asked for first, and then the reads are let through.
  - Proof: the four files over the stored view (159 tests) pass with a pause of 5, of 25, and of 150 ms: before an edit arrives, before it is stored, before it is counted, before its answer leaves, before a read arrives, and before a read is answered; 18 runs. Three older tests of #506 did not at first, as they looked at what is stored once an edit was sent, or counted reads. They wait for the answer now, or hold the reads.
- **`packages/editing/test`:** the key of an edit, that the history holds no operation, until which read a version is followed, and that a step of each type is followed only where a view shows it.
- **Two assertions** (tests-docs-12): the number of edits after Delete from View (keep children) is held, and the tests of `next` stand under a title of their own.
- **Random sequences:** 360 of drags, menu actions, Undos, and Redos, with pauses, refusals, and lost answers in 240 of them. No edit was stored at a place where it was not dropped. In one an Undo met a conflict, after an edit whose answer was lost and which the history does not have. In two, the last drag of the sequence pressed a connection that lies over the object, and moved nothing. All three are the same on the code from before this round.
- **Mutations:** 46, over the files that hold the rule, each failing at least one test. Four of them survived at first, and tests hold them now: relationships taken from the cache, an operation kept inside the key, one key for every edit, and the stored sizes of an edit that waits. One line whose removal failed nothing is gone, as nothing could tell its effect.
  - The order and the scene: the steps behind stay as shown: 2 fail; an Undo overtakes: 3; what the screen showed is kept for the Undo: 3; a step always keeps what the screen shows: 2; the halfway scene: 2; an edit without a scene to go back to: 1; an edit that waits goes back over the Undo: 1, without the sizes: 1, or not to the scene before it: 2.
  - The versions: no read ends the following: 4; an older read ends it: 2; another clock: 3; an extended following keeps its time: 1; the ends of a connection are followed unseen: 1, and its bendpoints: 1.
  - What is read: before the step is stored: 5; not anew: 1; at once for ARM: 1, for a drop: 1, for a connection drawn: 1, for the Magic Connector: 1, for Delete from Model: 1; the wait leaves the steps out: 6; the Undo is not noted: 5; ARM asks after a refusal: 1.
  - The rules of tests-docs-3, -5, and -6, each left out: 1 to 4.

## Documents and comments

- **ADR-0014:** the order of an Undo, what is kept of an edit, until when a version is followed, what is read after a step, when a gesture goes on, and the known limitations with #599 (order-3, scene-4). The bullet of #585 names its exception, a lost answer in a view that shows the step (tests-docs-8), which a test holds for Bring to Front.
- **`docs/testing.md`** names all places that hold what a view shows after an Undo (tests-docs-11).
- **Comments and a title** (tests-docs-9): `markStale`, the headers of `arrangeEdits.ts` and `sceneChange.ts`, and the test of the read after an undo.

No Archi source was ported.

## Findings that stay

- **order-3** (with order-8): a view that is closed and opened again between a step's answer and its read starts from the state before it. The cause is older than this branch and concerns every own edit: [#599](https://github.com/SynArch-NL/WebArchi/issues/599).
- **scene-4** (with scene-5 and scene-6): Copy, Cut, and the Format Painter of an object that came back, the order that someone else gave its siblings, and the place of a connection that came back differ until the read. Nothing is stored wrong by them, so they are named as limitations, and in the header of `sceneChange.ts`.

## Validation

- `pnpm check`: green. Unit suites: 423 files, 7,157 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- Smoke on a fresh smoke stack with Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration`, 173 of 173 steps passed. The GUI specs `diagram-editing`, `connections`, `acceptance`, `clipboard`, `quick-edits`, `arm`, `live-updates`, `touch-shell-edits`, and `touch-shell-menus`: 47 passed and 2 skipped, and in the projects of the tests that run alone 11 passed and one failed.
- The one that failed is "quick moves by the keys keep their place" in `quick-edits.spec.ts`. The view had asked for its read, which the test itself fetches and holds, and that fetch got no answer within 20 s. The machine ran other tests at the time. It makes no Undo. In a second smoke run, on a fresh stack with the machine quieter, the whole file passed three times (27 of 27), and 173 of 173 steps. Why the fetch got no answer is not known.
- The rest of the GUI suite was not run locally; the pull request's CI runs the smoke suite and the whole GUI suite.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no figure, connection, or text.

## Known limitations and follow-up

- What waits is named in ADR-0014 with its issues: #567, #568, #573, #574, #586, #587, and #599.
- A concept, a folder, or the model that gets an earlier version back by an own edit whose answer was lost is still followed to the later one, as on `main`: no read of a view tells of its version. Read in the code, and not tried.
- A preparation outside a view, such as a delete or a move in the model tree, reads its versions at once, also while an Undo is under way, and is then refused, as on `main`.
