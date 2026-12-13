# Commit summary: a drawn connection holds its place in the view's order while it reads its relationships (#498)

Closes #498.

## Scope

A connection drawn reads the relationships of its ends and may ask (Archi's New Connection question, the Magic Connector's menu, the touch shell's `⊕` picker and its questions) before its edit is known. Until now its edit joined the view's order only after that, so a gesture made meanwhile, such as a drag of another figure, was sent first, although the user made it later. This workset makes such a gesture hold its place in the view's order from the moment it is made, in both shells, while a refusal still drops it and what comes after it (decision 10 of `docs/performance-plan.md`, #457).

The comparable places, every gesture of the view whose edit joins the order only after a read or a question, were checked:

- **Changed, the same defect:** a cut, which reads the copy's snapshot before its delete, and a paste right after a copy, which waits for that copy's read. Both now hold their place while the copy is read.
- **Already in the order:** a reconnect and Invert Connection Direction (#449, #448), a new object with ARM, a move with ARM, and objects added from the model tree (`guardedInOrder`).
- **Not changed, as their edit belongs to the moment of the user's answer:** Delete from Model in a view reads the delete's impact and always asks before it deletes; its edit is made by the confirmation, which comes after any gesture made during the read, so sending such a gesture first keeps the user's order. Its question has no cancel callback either, so holding a place would need one in both shells. Find and Replace reads the view's versions before it replaces; it is an action of a dialog, not a gesture on the scene. Neither is changed here.

## Changes

- `apps/web/src/views/viewEdits.ts`: `PlaceInOrder` replaces `OutsideOrder` (#457), and `placeInOrder` replaces `outsideOrder`. A place is taken in the view's order at once; the edits after it wait until it hands its edit over (`send`, with an optional scene to show when its turn comes, as `show` does) or gives the place up (`end`). It reads and asks outside the order, and its guard begins only when it hands its edit over, the moment the edit was asked for (D6): the view's reads are not held while a question or the picker is open. A refusal before then aborts `dropped`, as before, which gives the place up and counts it among the dropped edits; a place handed over but not yet at its turn is dropped with the generation, as a preparation is. The guard's creation moved out of `guardedInOrder` into `newGuard`, which both use. `show` counts the places behind an edit with the preparations behind it, so that a shown edit names no connections while a place waits behind it.
- `apps/web/src/views/connectionEdits.ts`: `writeConnection` and `magicAt` take a place at once and hand their edit over in it; `createConnectedElement` takes the place of the gesture that chose the new element. The relations that a connection reads (`readRelations`, and the read before Archi's New Connection question) are read again when a gesture made meanwhile cancelled them (`uncancelled`): in the touch shell, a drag of another figure during `⊕`'s read changed the selection, which cancelled the shared read of the relations, and the picker then closed without a word.
- `apps/web/src/touch/touchConnect.ts`: `⊕`'s drag onto an object and its picker take a place; a choice in the picker hands its edit over in it, for an element the view shows, one it does not show, and a new element.
- `apps/web/src/views/clipboardEdits.ts`: a cut takes its place after starting its copy, whose wait for the earlier edits therefore does not include the cut itself, and shows the deletion when its turn comes; a paste takes its place before it waits for a copy under way.
- `docs/adr/0014-operations-api.md`: the bullet of #457 now says that a drawn connection holds its place in the order while it reads and asks, and names #498, the cut, and the paste.

No Archi code was ported.

## Tests

- `apps/web/test/views.test.tsx`, "a gesture while a connection drawn reads its relationships (#498)": an association drawn from Client to Archisurance while the relations are held, a drag of Insurant, then the relations: the connection is sent before the drag; the same with the Magic Connector and its first choice; and a connection that is refused drops the drag behind it, with the message that the edit after it was not done.
- The same file, "copying and pasting in a view": a cut with its snapshot held and a drag meanwhile sends the delete before the drag; a copy whose snapshot is held, a paste, and a drag send the paste before the drag.
- `apps/web/test/touchConnectDropped.test.tsx`, "a drag while `⊕`'s gesture reads the relationships in the touch shell (#498)": `Connect…` from Client with the relations held, a drag of Insurant with the mouse, then Archisurance chosen in the picker and "Associated to": the connection is sent before the drag.
- Mutations: with `placeInOrder` holding no place in the order and its `send` running the edit at the end of the order (as on `main`), all six new tests fail. Without `uncancelled` in `readRelations`, the touch test fails (the picker's read is cancelled by the drag, and the picker never opens).

## Validation

- `pnpm exec vitest run` in `apps/web` of `views.test.tsx`, `touchConnectDropped.test.tsx`, `touchConnect.test.ts`, `clipboard.test.ts`, `contextMenu.test.tsx`, `touchEdits.test.tsx`, `touchViews.test.tsx`, `touchMenus.test.tsx`, `move.test.tsx`, `readOnly.test.tsx`, and `magicConnector.test.ts`: 204 passed.
- `pnpm check`: green; the unit suites 386 files, 5740 tests passed and 2 skipped; the performance suite 7 files, 32 tests passed.
- Smoke stack with HealthyData `main` at `7befee5`: `pnpm smoke:integration` 169 of 169 steps passed; the GUI specs `connections.spec.ts` and `touch-shell-connect.spec.ts` 14 tests passed.

## Known limitations and follow-up

- ARM's read of relationships (`armFor`) and the read of the relationships of objects added from the model tree use the shared relations query without `uncancelled`; a gesture that cancels the read makes ARM offer nothing. That is other work than this issue and is not changed here (#511).
