# Commit summary: the review fixes of the time limit of a read that an edit waits for (#574)

Refs #574.

## Scope

The fixes for the agent's own review of the pull request of #574: five findings after the refutation, no candidate refuted, all fixed. Three of them had one cause, and that is gone: the rule that told which edits behind a nesting that is not made were made on it.

## The rule now

A nesting and a move out of an element are on the canvas before their relationships are read. When a read of theirs is too late, the edit is not made, and the edits of the view made after it are dropped, as behind a refused edit: they go off the canvas with it, one message counts them after the notice that names the edit and the reason, and a drag under way ends. They were made on a scene that never came, which ADR-0014 says is never stored.

This goes further than the words of the issue, which has what waits behind an edit go on. That still holds behind every other edit. Checked for each: a new element, a drop, a connection drawn, the Magic Connector's, `⊕`'s, a reconnect, a turn of relationships, a Cut, and a paste show nothing of what they leave before they are made. Order ▸ does show the new order at once; what waits behind it goes on as #510 decided, since it moves nothing on the canvas and nothing to another container. It is not changed here.

## Findings and what changed

1. **A delete of the element that an object was moved out of was stored without the move,** and took the object along. It is dropped with the move, and so is a Cut.
2. **A container nested in the object that was moved out of it** left neither on the canvas, and was sent and refused. It is dropped with the move.
3. **An alignment with the moved object, and a bendpoint of its connection,** were stored at a place that never came to be. They are dropped with the move.
   - For these three, `madeOn` (`sceneChange.ts`) and `takeOff` are gone. `dropBehind` of `viewEdits.ts` is what a Delete from View (keep children) that is not made did already, and both use it.
4. **Six rules had no test.** All six still hold, and each has one: an edit that a refusal dropped gives no second notice when its read is too late, in the order (a drop, a nesting) and in a place held (a connection drawn), and takes nothing along that was made after the refusal; a drag under way ends; a copy that fails leaves the newer one to wait for; and the dry run and the copy end at the limit.
5. **"No other read is tried again" was not so.** The query client reads the relationships and the concepts once more after an error. ADR-0014 and `commit-summary-574-reads-with-a-limit.md` say so now, the latter corrected in place. The retry stays: both tries are in the one limit, so an error that comes late in it ends as a read that is too late, which a test holds. Without it, one failed answer would store a nesting without its connection.

ADR-0014 has the rule in place of the one before, with keeping the edits that do not depend on the nesting as not chosen, and `docs/testing.md` says where it is held. `main` was merged in first.

No Archi source is ported.

## Validation

- `pnpm check`: green on `main` at `574edd4d` merged in: 9,005 unit and component tests (2 skipped) and the 32 of the performance suite, with the generators, types, lint, format, documents, and architecture rules.
- The tests of the three findings of behaviour fail on the code before this round. Ten other changes of the code each make at least one test fail: a notice for a dropped edit, in the order and for a place in it; no end to a drag under way; moves by the keys that are left out; the older copy's failure that ends the wait for the newer one; the dry run or the copy that goes on after the limit; edits behind a nesting that go on; a nesting that counts itself among them; and one that stays on the canvas.
- No smoke run in this round: the smoke suite and the GUI suite run in the pull request's CI. No smoke test, GUI flow, or frozen drawing goes by a read that is not answered. No stack test was run, so no Trilibre commit applies; the one of the first commit is in its summary.
- Not run: a flow in a browser with a read that is not answered.

## Known limitations

- Whoever nests an object and goes on while the app-api does not answer makes the later edits of that view again. That takes a read of more than 10 s, or 20 s for the view.
- The limitations of the first summary hold, but for one: several nestings behind each other no longer take 10 s each, as the first one takes the others along. Several drops still do.
