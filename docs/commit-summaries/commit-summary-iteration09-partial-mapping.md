# Commit summary: iteration 9, partial mapping

## Scope

Workset 3 of iteration 9 (the model edits API), on the branch `iteration09`. `model-rdf` maps a part of a model to triples, as it maps a whole model, and works out the change between the stored triples of a part and the triples it should have. The operations of the next worksets write with it (ADR-0014).

## Main changes

**`packages/model-rdf/src/to-triples.ts`:**

- **The writer of objects is shared.**
  - `modelToTriples` and the new `objectsToTriples` write with the same `createWriter`.
  - `collectIris` and `targetPositions` take a list of objects, not only a model.
  - A whole model maps to exactly the same triples as before: the round trips compare the triples in order.
- **`objectsToTriples(placed, options)`** writes a part of a model:
  - each placed object with everything it contains, at its container and position;
  - the model itself when it is placed without a container.
- **A reference to an object outside the part** resolves in this order:
  1. through `resolve`;
  2. otherwise by the kind of IRI of the referenced type, when every stored class of that type has the same kind: a concept, a view, a diagram component, or a profile;
  3. otherwise it fails with `UnresolvedReference`, as before.
- **The place of a connection among the connections of its target:** a caller passes the stored places as `targetPositions`, and they take precedence. A part does not always hold the target, or all its connections; a connection without a stored place gets it from the part.
- **Objects without an Archi ID,** such as properties, get the IRI of their index in their list, which is their position. ADR-0014 records this: a move renumbers the properties it moves.

**`packages/model-rdf/src/change.ts` (new): `tripleChange(stored, next)`.**

- It returns the IDs of the stored triples to delete, and the triples to insert.
- A triple that stays keeps its ID.
- Literals with another datatype are other triples.
- A triple stored twice keeps one copy; a triple listed twice is inserted once.
- A value set back to its default is not written, so its stored triple is deleted.

**Tests: `packages/model-rdf/test/partial-write.test.ts` (new).**

- **Every object with an Archi ID, written alone at its stored container and position:**
  - in every reference model (the twelve of the round trips, Archisurance and the kitchen sink among them) and in 25 generated models;
  - gives exactly the triples that the whole model gives for it and everything it contains.
- **The model placed without a container** gives the whole model.
- **References outside the part** resolve by kind and through `resolve`.
- **Properties are named by their position.**
- **The change between stored and next triples:**
  - nothing for the same triples;
  - only what differs;
  - what the part lost and gained;
  - datatypes;
  - duplicates;
  - a value set back to its default is deleted.

**`docs/adr/0014-operations-api.md`:** how an edit writes its change.

## Validation

- **`pnpm check`:** passed with 1049 tests, the mapping budget of the large model included.
- **Integration smoke:** 45/45 steps, on a smoke stack rebuilt from clean. The import maps with the refactored writer.
- **The large model:** the mapping budget in `test:performance`, part of the check.
- **Preview:** not updated. The app-api's behaviour does not change: the whole-model mapping gives the same triples, and nothing uses the partial mapping yet.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **The operations** read their objects with `triplesToObjects`, write them with `objectsToTriples`, and send the `tripleChange` (workset 4).
- **Positions at the end of a folder** are worked out by the operations that append (worksets 6 and 8).
