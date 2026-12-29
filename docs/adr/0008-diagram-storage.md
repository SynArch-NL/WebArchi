# 0008. Diagram storage as triples

- Status: Accepted (by the user on 2026-10-09)
- Date: 2026-10-09
- Decides: development agreements §12-A, on the measurements of iteration 4 ([measurements/iteration04-storage.md](../measurements/iteration04-storage.md))
- Builds on: [ADR-0007](0007-rdf-mapping-of-models.md)

## Context

[ADR-0007](0007-rdf-mapping-of-models.md) stores every part of a model as triples, including the diagrams:

- every diagram object and connection is a resource;
- its bounds are four literals;
- every bendpoint is a resource of its own.

Decision A asked whether that holds up, or whether geometry and style should become a compact literal per view or per object. The recommendation was to prefer everything as triples as long as the budgets allow it.

Workset 10 measured on HealthyData `main` `45f1402`:

- **Diagram components are more than half of every model:** 64 % of the 7,082 triples of Archisurance, and 53 % of a generated model.
- **Of Archisurance:**
  - the bounds (`x`, `y`, `width`, `height`) are 996 triples (14 %);
  - the bendpoints are 296 triples (4 %);
  - fill colour, font, text alignment, and figure are 234 triples (3 %).
- **Every write validates the whole dataset**, and a small change costs three such validations: 2.4 s next to the profile and one model, and 24.8 s at 147,000 triples.
- **The practical capacity is about 160,000 triples**, limited by the memory of HealthyData's validation worker.
- **Reads scale with the model:** an export of Archisurance takes about 160 ms at every dataset size.

## Options

1. **Everything as triples** (ADR-0007, as built).
2. **Concepts and view references as triples, geometry and style as a compact literal**, per view or per object.

## Decision

Option 1: diagrams stay triples, as ADR-0007 maps them.

- **The granularity does not decide the budgets.** A move under option 1 deletes and inserts two to four literals of one resource. Under option 2 it replaces one literal. Both are one transaction, and HealthyData validates the whole dataset for either.
- **Option 2 saves about 15 % of the triples of a model.** Bounds, bendpoints, and styles are 21 % of Archisurance, minus one literal per object and connection. That gives less than 20 % more capacity and slightly faster validation, not the factor of ten that an editor mutation below 1 s needs at a few models.
- **Option 2 costs:**
  - SHACL can no longer check the geometry and style values; the app-api would need a parser and its own checks for the literal;
  - every change would read, change, and write the whole literal, so two edits of different attributes of one object would conflict;
  - the mapping would get a second level, and the import, export, and round trips a second format;
  - read models could no longer select single attributes.
- **The cost is in validating the whole dataset.** The gap to the budgets is closed in HealthyData (incremental validation, one validation per commit, a larger worker heap), not by fewer triples per diagram.

## Consequences

- A diagram edit is a process action that changes the triples of the touched resources in one `POST /triples/transaction`. An editor sends a drag or resize as one operation when it ends, not per mouse move.
- A read of the view that arrives during a drag, a resize, or moves by the arrow keys does not break the gesture off (decided by the user on 2026-10-14): the engine holds the read until the gesture ends, shows it then if the gesture changed nothing, and drops it if the gesture made an edit, since the read after that edit follows. The gesture's operation expects the versions of the read the gesture started from, so that a change by someone else in between still meets `409 ConflictingChange` (ADR-0014). A marquee and a creation from the palette go on over the new read.
- A read of the view also waits while the user's own edit of that view is under way, from the end of its gesture or the action that asked for it until its answer, and a read that began before that answer is not shown, as a newer one follows (decided by the user on 2026-11-06, decision 1 of the performance plan; built in issue #69): before, a read that began before a later edit was stored took that edit off the screen for a moment, and a drag that started from the old place was lost. An edit that the app-api refuses takes along the edits of the view that wait behind it, which were made on a scene that holds the refused one: they are dropped with one message, a gesture under way ends, and the engine goes back to the scene the refused gesture started from (decision 10, 2026-11-07). An edit whose outcome is not known (no answer, an answer without a code of the contract, or `StorageUnavailable`) may be stored: nothing goes back, the waiting edits are dropped all the same, everything is read again, and the view takes no change until a read that began after that moment is shown; a view that the edit itself deleted ends that wait. A view that opens waits in the same way for every edit of the model, wherever it was made (decided by the owner on 2026-12-29, issues #587 and #599, [ADR-0014](0014-operations-api.md)). The rule for an open view is `ViewReads` in `packages/editing`, where `REFUSAL_CODES` lists the refusals, and what is not on that list counts as not known; the rule for a view that opens is `ModelEdits` in the web's editing.
- After its own edit, the view is read again only when the edit can have changed it, and once the edits handed over are done: a move, a resize, or a bendpoint drag reads the view alone, and that read starts after a quiet moment, as the screen shows the result already; an edit that brings something the screen lacks starts its reads as soon as the stack is idle (decided by the user on 2026-11-06, decision 2 of the performance plan; built in issue #71). Five quick drags are then five writes and one read of the view.
- Option 2 is revisited only if HealthyData validates incrementally and the number of triples per write then turns out to dominate.
- The triple counts of ADR-0007 stay the basis for capacity: a model of Archisurance size takes 7,082 triples, and the large model of iteration 3 does not fit in one dataset (593,472 triples).
