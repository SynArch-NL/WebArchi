# Commit summary: the second review fix of a restore without targets (#361)

## Scope

The second own review of pull request #409 (issue #361), "Claude review", round 2: a review of the first round's fixes (`f2f3871`) from every angle, with probes and mutations; the coordinator weighed its one candidate against Archi's source. One finding (P3) holds and is fixed here; nothing is refuted. The review found no paste that worked before and is now refused: only a copy whose top-level objects are all view references that cannot be pasted, with connections, changes its outcome, from a 500 to a 400.

## Fix

- **`docs/archi-analysis.md` §4.6 misstated Archi for a view reference pasted into the view it refers to.** It grouped that case with references to a view outside the model, "where Archi offers it … and then pastes nothing". Archi pastes such a reference: `CopySnapshot.isValidPasteComponent` accepts a reference to any view of the target's model, the target view included (only Archi's drag and drop excludes the same view). WebArchi leaves it out, as the app-api did before this pull request (`addComponents` refuses a reference to its own view). The section now records the two deviations apart, each with Archi's class and WebArchi's reason; the clause about a nested child, which a view reference cannot have, is gone.

## Not fixed

Nothing.

## Validation

- Archi's `CopySnapshot.canPasteToDiagram` and `isValidPasteComponent` read again for the statement; the formatter and `pnpm docs:check` on the changed documents.
- Text only: no tests, smoke run, or HealthyData commit for this workset; the first round's run stands (HealthyData `main` at `f6071c6`).

## Known limitations and follow-up

As in the earlier summaries of #361.
