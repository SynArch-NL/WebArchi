# Commit summary: no paste of an older copy after one that failed (#574)

Refs #574, pull request #660.

## Scope

The last review of the pull request had one finding (P2). Paste Special waited for the copy being read, but did not look at why it could not be read. So after 10 s it asked its question about the copy held before, and pasted that one. The owner decided on 2026-12-29 that a paste after a copy that failed is not made, with a notice.

## Main changes

- **Paste Special** follows the same rule in both shells. When the copy cannot be read, it asks nothing, and the notice of a Paste that is not made shows. Both shells had a copy of the same lines, which are now one function of `clipboardEdits.ts`.
- **The rule holds until the next copy or cut,** and no longer only for a paste asked for while the copy was being read. A paste after the copy had failed still took the older one, which is not what the user copied last. A copy or a cut here, or one in another tab, ends it (`clipboard.ts`).
- ADR-0014 and the issue say the same.

Comparable places: the paste of the model tree takes what was cut there and waits for no read. No other caller waited for the copy.

## Archi

Nothing ported. Archi's copy is done before a paste can start, so it has no such case.

## Validation

- New or changed tests: `clipboard.test.ts` (what ends the rule), `readsInTime.test.tsx` (the classic shell, a copy that is not answered), and `touchStyle.test.tsx` (the touch shell, a copy answered with an error). They fail when Paste Special does not look at the failure, and when the failure is forgotten once it is told.
- `pnpm check` passes with `main` merged in: 9,101 unit and component tests (2 skipped), and the 32 of the performance suite.
- CI runs the smoke suite and the GUI tests.
