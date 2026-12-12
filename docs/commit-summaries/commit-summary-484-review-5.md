# Commit summary: the own review of the fourth review fixes of the label bound (#484)

## Scope

The own review of the fix commit `26b7dea` of pull request #494. That commit counts the properties that a label reads against the read's budget only, not against the label's own bound. It also corrects the stated time of the budget and one figure in ADR-0022, and links the known gaps #500 and #501. The coordinator read the diff of `packages/core/src/label-expressions.ts` and checked the reader. This summary records the review; it changes no code.

## Review and outcome

No finding.

- **Property reads stay bounded:** both reads that render labels, `viewLabels` and `folderRenderedTexts` in `apps/app-api/src/models/reader.ts`, give every label the read's budget (`labelBudget()`). So property reads are still bounded per read. A label rendered without a budget reads its object's properties linearly, once each.
- **The test of a label beyond its work** now allows the property work beside `LABEL_WORK`. That follows from the change and weakens nothing.
- **The corrections to `commit-summary-484-review-fixes-3.md`:** that summary belongs to this pull request and is not merged yet. Two of its statements were factually incorrect, so AGENTS.md allows correcting it.

## Validation

- The fix agent's full check at `26b7dea` passed.
- HealthyData: no stack ran in this review. The branch's last smoke run used `7befee5`.

## Known limitations

#500 and #501, as the PR's summaries record.
