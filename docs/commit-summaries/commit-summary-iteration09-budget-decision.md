# Commit summary: iteration 9, the decision on the mutation budget

## Scope

The user's decision at the close of iteration 9 (2026-10-12), on the branch `iteration09`.

The mutation budget (below 1 s) is accepted as it stands:

- **operations on one object meet it;**
- **writes that add many triples stay above it for now,** such as the duplicate of a view (2.2 to 2.4 s) and the restore of a large delete (1.4 to 2.0 s).

A change in HealthyData that would meet it was offered and not chosen for now. Examples are a commit that validates once, or faster incremental validation of large inserts.

## Main changes

- **`docs/todo.md`:**
  - the decision is in "Decisions taken", and no longer under "Waiting for the user";
  - the large writes are in the backlog;
  - the next step is the merge of pull request #13 and then iteration 10.
- **`docs/development-plan.md`:** the acceptance of iteration 9 names the decision.
- **`docs/measurements/iteration09-mutations.md`:** the decision, before what was asked.

## Validation

Documentation only. No code changed, so no tests or smoke runs were repeated; the last runs are those of `commit-summary-iteration09-review-fixes.md`, on HealthyData `main` `a323979`.
