# Commit summary: a view's connection prefixes in labels are found once per read (#501)

## Scope

Issue #501, found in the fourth review of pull request #494 (#484): `viewLabels` in `apps/app-api/src/models/reader.ts` answered the renderer's question for the relationships of a concept by filtering every relationship of the read, once for each distinct connection prefix (`$serving:source{…}` and the others) in each label, and the work count of the labels (`LABEL_READ_WORK`, ADR-0022 choice 10) did not see that time. A view of 5,000 figures and 5,000 relationships with the prefixes in each label took 5.9 s at 2% of the budget, and one concept shown 5,000 times 18 s. This workset finds a concept's relationships through an index made once per read, looks at each concept's relationships once per read and end, and counts what remains as the labels' work.

## Cause

Two products of labels and relationships:

- the reader's context filtered all relationships of the read for each question, so each prefix of each label cost the read's relationships;
- the renderer walked the relationships of the concept for each prefix of each label until one of its kind, so one concept shown by many figures cost its relationships per label, also with an index (the in-memory context of core, `labelContext`, had one already).

## Changes

- `packages/core/src/label-expressions.ts`:
  - `relationshipEnds` (new, exported): the relationships by the ID of the concept at each end, in the order given, made on the first question. `labelContext` uses it in place of its own index, and the reader too.
  - The renderer keeps, per context, the classes of a concept's relationships at each end, each with the first relationship of that class in model order (`relationshipOfKind`), so that it asks the context once per concept and end in a read, and a prefix looks at those classes only. The first class that holds the prefix's kind gives the first relationship of that kind, as Archi's walk does.
  - Each relationship that it looks at, when it makes those classes and when it looks up a kind, and each connection of a figure in the view that a prefix looks at, counts as `RELATIONSHIP_WORK` (128 characters) against the read's budget, as a property does (`PROPERTY_WORK`), and in `LabelWork.relationships` (new, optional) for tests and measurements.
  - The comment of `LabelContext.relationships` says that a context stands for one state of the model and answers from an index; that of `LABEL_READ_WORK` no longer names #501 as a gap.
- `apps/app-api/src/models/reader.ts`: `viewLabels` answers with `relationshipEnds` over the read's relationships, in the order that it sorted them before.
- `docs/adr/0022-rendered-documentation.md`, choice 10: the gap of the connection prefixes is recorded as closed, with the count and the measured time; the tests named there include the new one.

The comparable places were checked. `folderRenderedTexts` gives the renderer no relationships (`relationships: () => []`): the connection prefixes apply to a figure or a connection in a view (`Connectable`), never to a concept or a view in the model tree, so the tree asks nothing of them. Its other lookups, and the view's (`byId`, `parentOf`), are maps. The read smoke's oracle (`tests/integration/read-smoke.mjs`) uses `labelContext`, which now shares the index. The web renders no label expression itself.

## Archi sources read

`AbstractTextRenderer.getObjectFromPrefix` in `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`: a connection in the view first, then the first of the concept's relationships (`getSourceRelationships`, `getTargetRelationships`) whose class name holds the prefix's kind. No new port; the result is Archi's. Archi walks the relationships for each lookup, without a bound.

## Choices

1. Where a concept's relationships are found once.
   **Chosen:** the context answers from an index made once per read (`relationshipEnds`, in core, shared by the reader and the in-memory context), and the renderer keeps, per context, the first relationship of each class for each concept and end. A read renders its labels with one context, so the walk happens once per read and is counted where the renderer counts its other work.
   **Not chosen:** the reader's index alone: the renderer's walk of one concept's relationships for each prefix of each label stays a product, the review's 18 s case. A lookup by kind on the context (`relationship(concept, end, kind)`): the walk would move out of the renderer, outside the work count. A cache given in `LabelOptions` beside the budget: every caller, the read smoke's oracle included, would have to pass it, where the context is there already.
2. How the lookups count.
   **Chosen:** 128 characters per relationship or connection looked at, against the read's budget only, as a property; measured, the renderer takes some 0.3 s for the labels of 5,000 figures with every prefix over 5,000 relationships (about 70 to 120 million characters counted), also when they show one concept.
   **Not chosen:** against the label's own bound too: the label that first asks for a concept pays for all its relationships, so a concept with many of them would give that label the error text where the next renders. Not counting the connections of a figure in the view: they are few per figure, but they are time of the labels as well.

## Tests

- `packages/core/test/label-expressions.test.ts`, a new block (issue #501): the first relationship of each kind in model order, at both ends, with mixed classes; a concept with 2,000 relationships at each end shown by 300 figures with every prefix asks the context once per end, and looks at exactly 2 × 2,000 relationships and 300 × 24 × 4 classes, linear in the relationships and the labels, counted against the read's budget; the connections of a figure in the view count too.
- `apps/app-api/test/reader-connection-prefixes.test.ts` (new): a view of a chain of 300 concepts, each with every prefix, renders the labels of the in-memory model; the read indexes its 300 relationships once, each once, and the renderer looks at no more than 2 × 300 + 24 × 2 × 300. The test wraps `relationshipEnds` and `renderLabel` of core to count.
- Mutations, each failing a test: the reader's filter back in place of the index (the reader's test: no index made); the renderer without keeping a concept's classes per context (the core test: the context is asked for the concept's relationships 3,896 times, until the read's budget ends); the lookups counted but not spent against the budget (the core test's comparison of the work with the relationships looked at).

## Validation

- `packages/core` and `apps/app-api`: the changed and new tests pass, with `test/reader.test.ts` (50 tests with the new file); ESLint, Prettier, and the type checks of both passed on the changed files.
- `pnpm check`: 5,738 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- Smoke run on a fresh smoke stack with HealthyData `main` at `b023406`: `pnpm smoke:integration` passed 169 of 169 steps, the read smoke included, and the GUI spec `formatting.spec.ts` passed 9 tests.

## Known limitations and follow-up

- The classes are kept per context, so a context must not be used across a change of the model; the app-api makes one per read, and `labelContext` was a snapshot already (its index was made once).
- The reader orders a view's relationships by their ID, not in model order, as before this change.
