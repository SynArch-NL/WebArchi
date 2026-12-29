# Commit summary: what a paste takes, after the review of the paste after a failed copy (#574)

Refs #574, pull request #660.

## Scope

The findings of the review of the last change (`commit-summary-574-review-fixes-2.md`): two P2 and two P3. All are fixed.

## Findings and what changed

- **A paste that waited for a copy which a later copy replaced took the one held before both, without a word (P2).** It takes the copy that it waited for now, also when the clipboard keeps the later one (`copyToPaste` of `clipboard.ts`). The offset of its next paste goes with that copy. `main` did the same, and it is the owner's rule for a copy that failed: a paste never takes an older copy than the user asked for.
- **The notice of a paste after a failed copy gave the error of that copy as its own reason (P2),** and read the model again at every press when that was a missing object or no access. The copy tells its reason itself; the paste says that the last copy or cut failed, and to copy again (`editing.reasons.copyFailed`). It reads nothing.
- **Another tab, and the page after a reload, still pasted the older copy (P3).** After a copy that failed, the browser's storage keeps the copy before it no longer. The page itself still holds it, so that its Paste can be chosen and says why it is not made.
- **Two rules had no test (P3):** Paste Special asks only when the copy can be pasted into the view, and the end of a session ends the rule. Both have one.

ADR-0014 says the same.

Comparable places: Cut makes its copy in the same way, and is not made when that fails. The paste of the model tree takes what was cut there, and waits for no read.

## Archi

Nothing ported. Archi's copy is done before a paste can start, so it has none of these cases.

## Validation

- New or changed tests in `clipboard.test.ts`, `browserStorage.test.ts`, `readsInTime.test.tsx` (the classic shell), and `touchStyle.test.tsx` (the touch shell). Each of these makes at least one of them fail: a paste that takes the copy held in place of the one it waited for; one that takes it after the session ended; the older copy left in the storage; the copy of another tab removed from it; a refusal that outlives the session; an offset that is not kept; and Paste Special that always asks.
- `pnpm check` runs on the merged tree before the pull request is marked ready.
- CI runs the smoke suite and the GUI tests.

## Known limitations

- When a copy fails here while another tab still reads one of its own, that tab no longer keeps its copy, as it hears that the storage has none. A paste that waits there still takes it.
