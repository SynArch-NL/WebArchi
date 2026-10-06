# Commit summary: iteration 1, decisions D, NS, R, and I

## Scope

Records the user's answers to the four open decisions that were due at the end of iteration 1, and carries out decision I (moving the commit summaries). The GitHub repository description and the titles and descriptions of pull requests #1 and #2 were translated to English as well; those live outside the repository.

## Decisions

| Decision | Outcome | Record |
| --- | --- | --- |
| D | Relationship rules as data in OneDB, enforced in the app-api; the client uses the same evaluator for feedback; SHACL for structure only | [ADR-0003](../adr/0003-relationship-rules-as-data.md) |
| NS | First investigate existing ArchiMate ontologies in the first workset of iteration 2; the user decides on the resulting proposal | development plan §5 and iteration 2 |
| R | Hybrid: the agent writes the kitchen sink model as an `.archimate` file; the user opens, checks, and saves it again in Archi 5.x desktop; the saved file becomes the frozen fixture | development plan §5 and iteration 3 |
| I | Commit summaries in `docs/commit-summaries/`, file names unchanged | [ADR-0004](../adr/0004-commit-summaries-folder.md) |

## Main changes

- **New ADRs:** `docs/adr/0003-relationship-rules-as-data.md` and `docs/adr/0004-commit-summaries-folder.md`; the ADR index lists them.
- **Moved:** the five existing commit summaries from `docs/` to `docs/commit-summaries/`, with their file names unchanged. The ADR links in `commit-summary-iteration00-repo-setup.md` now use `../adr/`.
- **`AGENTS.md`:** the naming rule for commit summaries points to `docs/commit-summaries/commit-summary-<iteration-or-topic>.md` (ADR-0004).
- **`docs/development-agreements.md`:** §11 points to the new location; §12 marks D and I as decided with their ADRs; §13 links to the moved summary; the status line no longer suggests that all §12 items are open.
- **`docs/development-plan.md`:**
  - §5 marks D, R, and I as decided and moves NS to after the first workset of iteration 2;
  - iteration 2 describes the ontology research as its first workset;
  - iteration 3 describes the hybrid approach for the kitchen sink model;
  - §6 links decision D to ADR-0003.
- **`README.md`:** the documentation overview links to `docs/commit-summaries/`.
- **`docs/todo.md`:** worksets of iteration 1, the decisions taken, what is waiting for the user, and the planned first workset of iteration 2.

## Affected Archi sources

None.

## Validation

- All relative Markdown links resolve, including the links from the moved summaries.
- `git diff --check`: no whitespace errors.
- `pnpm check`: passed.
- **Smoke tests:** not affected; documentation only. **Preview:** no update needed.

## Limitations and follow-up

- Decision NS is open until the ontology research in iteration 2 is done.
- The kitchen sink model (iteration 3) needs a moment in which the user opens and saves the file in Archi 5.x desktop.
