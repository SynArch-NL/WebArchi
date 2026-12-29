# Commit summary: what a paste takes, after the reviews of the paste after a failed copy (#574)

Refs #574, pull request #660.

## Scope

The findings of the review of the last change (`commit-summary-574-review-fixes-2.md`), two P2 and two P3, and of the review of their fixes, also two P2 and two P3. All are fixed but one of the first review, which is a known limitation now.

## Findings and what changed

- **A paste that waited for a copy which a later copy replaced took the one held before both, without a word (P2).** It takes the copy that it waited for now, also when the clipboard keeps the later one (`copyToPaste` of `clipboard.ts`). The offset of its next paste goes with that copy. `main` did the same, and it is the owner's rule for a copy that failed: a paste never takes an older copy than the user asked for.
- **The notice of a paste after a failed copy gave the error of that copy as its own reason (P2),** and read the model again at every press when that was a missing object or no access. The copy tells its reason itself; the paste says that the copy or cut before it failed, and to copy again (`editing.reasons.copyFailed`). It reads nothing. "Before it", as that need not be the last one: a later copy may be read since the paste was asked for.
- **Another tab, and the page after a reload, still paste the older copy (P3).** This stays, and ADR-0014 names it as a known limitation, with the same while a copy is still read. The first fix took the older copy out of the browser's storage when a copy failed. The second review found that another tab, which was reading a copy or a Cut of its own, then lost that one without a word, while the Cut still took its objects out of the view. That loses what the user made; the limitation does not, and the page of the copy tells that it failed.
- **Paste Special asked about the copy that it waited for, and its answer pasted the one made last (P2, the second review).** The question waits for the copy made last now, so both are about that one.
- **Two rules had no test (P3):** Paste Special asks only when the copy can be pasted into the view, and the end of a session ends the rule. Both have one.

ADR-0014 says the same.

Comparable places: Cut makes its copy in the same way, and is not made when that fails. The paste of the model tree takes what was cut there, and waits for no read.

## Archi

Nothing ported. Archi's copy is done before a paste can start, so it has none of these cases.

## Validation

- New or changed tests in `clipboard.test.ts`, `browserStorage.test.ts`, `readsInTime.test.tsx` (the classic shell), and `touchStyle.test.tsx` (the touch shell). Each of these makes at least one of them fail: a paste that takes the copy held in place of the one it waited for; one that takes it after the session ended; a refusal that outlives the session; an offset that is not kept; Paste Special that always asks; and one that asks about the copy that it waited for alone.
- `pnpm check` runs on the merged tree before the pull request is marked ready.
- CI runs the smoke suite and the GUI tests.

## Known limitations

- Only the page of a copy knows that it is being read or failed (above, and ADR-0014).
