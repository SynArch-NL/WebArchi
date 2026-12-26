# Commit summary: the review fixes of the moved row in the model tree (#582)

## Scope

The first version of pull request #583 changed a test only: it let the GUI flow wait until the tree showed the moved row in its new folder. The agent's own review of commit `251692b` left three findings after the refutation; no candidate was refuted. The review found that the product has the defect. This round fixes it, and [commit-summary-582-cancelled-read.md](commit-summary-582-cancelled-read.md), the corrected summary of the first commit, describes the change.

## Findings and what changed

- **The flow failed on a defect of the product.** A click that takes the Properties panel to another object cancels the read of a folder, and the tree took its old data. Fixed: `readQuery` reads the folder again, and every read outside a component uses it.
- **The wait could pass on the state from before the Undo.** Fixed by the same change: the flow needs no wait, so `expectRowIn` is gone from `tests/gui/support.ts` and from the flow.
- **The new texts described a behaviour that the tree does not have.** The paragraph in `docs/testing.md` and the comment of `expectRowIn` are gone, and the summary of the first commit names the real cause.

Every finding is fixed.

## Validation

As in the summary of the change. The smoke suite and the whole GUI suite run again in the pull request's CI.
