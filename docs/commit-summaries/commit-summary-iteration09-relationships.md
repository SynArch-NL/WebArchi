# Commit summary: iteration 9, relationships

## Scope

Workset 10 of iteration 9 (the model edits API), on the branch `iteration09`.

- **Creating a relationship** between two concepts of a model, when the relationship rules installed in OneDB allow it (ADR-0003):
  - the relationships matrix;
  - the junction rules, against the relationships stored at both ends;
  - `hasDirectRelationship`: never between a relationship and a concept it connects already.
- **Where it goes:** at the end of the Relations folder, or of a given folder below it.
- **Its name:** none, unless the client gives one.
- **Its inverse:** a delete.
- **Changing the attributes** of relationships and junctions, each with its inverse:
  - the access type of an access relationship;
  - whether an association is directed;
  - the strength of an influence;
  - the type of a junction.

  The default values (write access, undirected, an empty strength, and the "and" junction) are stored as absent.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`model/util/ArchimateModelUtils`:**
  - `isValidRelationship` with the junction rules, and `hasDirectRelationship`;
  - `getValidRelationships`, whose list the 400 answer names.

  The rules were ported to `packages/core/src/relationship-rules.ts` in an earlier iteration. The app-api now runs them on the relationships it reads from HealthyData.
- **`model/impl/ArchimateModel.getDefaultFolderForObject`:** a new relationship goes to the Relations folder.
- **`CreateDiagramArchimateConnectionWithDialogCommand`:** a new relationship gets no name.
- **The property sections, each an `EObjectFeatureCommand` without further checks:**
  - `AccessRelationshipSection`;
  - `AssociationRelationshipSection`;
  - `InfluenceRelationshipSection`;
  - `JunctionTypeSection`.
- **Tests mirrored:**
  - `ArchimateModelUtilsTests`: `testHasDirectRelationship`, and `testGetValidRelationships` with its order;
  - the junction cases of core's rule tests, here with the relationships stored in HealthyData.

## Deviations

- **Archi creates relationships only in a view,** as a connection, or through scripts and imports. The API creates one in the model, so that the view operations of iteration 11 can build a new connection on it.
- **The folder is optional.** Archi always uses the Relations folder; the API also accepts a folder below it, as the model tree's drag and drop allows. A folder outside the Relations folder is answered with 400 `WrongFolder`.
- **When a relationship exists already, Archi's connection dialog offers to reuse it.** That choice belongs to the GUI of the view operations (iteration 11). The API creates another relationship, which Archi allows too.
- **Access types use the read model's names:** write, read, access (Archi's unspecified access), and readWrite.
- **An attribute that the class of the object does not have** is answered with 400 `NotApplicable`. Archi only shows the section for the classes that have it.

## Main changes

**`apps/app-api/src/models/operations.ts`:**

- `createRelationship` in the create path:
  - reads both ends (404 for a missing one);
  - reads the relationships at both ends, and the classes of the concepts at their other ends, so that the junction rules of core can run;
  - checks the new relationship with the matrix that the metamodel loaded from OneDB;
- the attribute operations change the relationship or junction as the text operations do, through the partial mapping, which leaves default values out;
- new option `rules` of the editor: the relationship matrix that the metamodel loaded from OneDB;
- new codes:
  - `InvalidRelationship` (400), which names the types that are allowed;
  - `NotApplicable` (400);
  - `MetamodelUnavailable` (503), while the rules are not loaded.

**`apps/app-api/src/server.ts`:** the editor takes the rules from the metamodel service.

**The contract:**

- `ConceptTarget`;
- `CreateRelationshipOperation`;
- `SetAccessTypeOperation`, `SetDirectedOperation`, `SetStrengthOperation`, and `SetJunctionTypeOperation`.

**The generated client:** regenerated.

## Tests

**`apps/app-api/test/relationships.test.ts` (new):**

- a relationship is created without a name at the end of the Relations folder, with its ends, version, inverse, and last change;
- an undo and a redo with the client's ID; 409 `ObjectExists` for an ID that is taken;
- several relationships of one type between the same concepts;
- 400 `InvalidRelationship` for a type that the matrix does not allow, naming the allowed types in Archi's order;
- the junction rules against stored relationships:
  - the concepts that lead into a source junction are checked against the target;
  - the source is checked against the concepts that a target junction leads to;
  - a junction has one type of relationship;
- `hasDirectRelationship`, in both directions and from the other end; another concept may relate to the relationship;
- a folder below the Relations folder, and 400 `WrongFolder` for a folder elsewhere;
- 404 for a missing end; 400 `UnknownType` for an element type, and for a relationship type in `createElement`;
- the installed rules decide: a matrix with serving only refuses an assignment; 503 `MetamodelUnavailable` while the rules are not loaded;
- each attribute is changed, and its inverse gives the earlier version back;
- the defaults are stored as absent: write access and an and junction leave no triple;
- 400 `NotApplicable` for a strength on an access relationship, and an access type on a junction.

**The other tests of the editor** (`operations-app.ts`, `deletion.test.ts`, `operations.test.ts`) pass core's generated matrix as the rules.

**`tests/integration/operations-smoke.mjs`:**

- a composition from an actor to a role of the imported Archisurance is refused by the rules installed in OneDB;
- an association between them is created, made directed, undone back to its version, and deleted through the inverse of its create.

## Validation

- **`pnpm check`:** passed with 1122 tests and the 6 performance budgets.
- **Integration smoke:** 57/57 steps; the create took 520 ms, on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **A change of a junction's type does not check its relationships again;** Archi does not either.
- **Concurrent writes:** the rules are checked on the read of the change. A concurrent change at a junction makes the commit fail on the state hash of the model's last change, and the store builds the change again from a new read.
- **Specializations** follow in workset 11.
