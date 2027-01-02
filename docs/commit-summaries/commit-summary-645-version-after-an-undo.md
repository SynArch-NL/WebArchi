# Commit summary: an Undo gives an object its earlier version back, whatever the order of its features (#645)

## Scope

The version of an object was a hash that included the places of its features. A format, an ARM setting, or an appearance default at its default has no feature, so setting one back took its feature away, and the Undo added it at the end of the list. The object then held the same values under another version, and the Undo of the edit before it was refused as a conflict and left the history.

The version no longer depends on the order of the features. What is stored, what an operation writes, and what an Undo expects are as they were.

## Changes

- **`apps/app-api/src/models/versions.ts`:** the three functions that give a version (of an object, of many objects, and of the whole content of a model) take the features of each object in the order of their names (`withFeaturesByName`). Features of one name, which a file can hold, keep their order among themselves, as the first of them counts.
- **`packages/model-rdf/src/iris.ts`:** `featureIri` and `ownerOfFeature`, as no service builds or slices an IRI itself.
- **`packages/core/src/appearance-defaults.ts`:** the comment of `withAppearanceDefaults` alone. An appearance default that comes back still takes its place among the other ones (#570); the version does not need it any more.
- **Documents:** ADR-0014 says what of the order is in a version, which versions this changes, and what was not chosen; `docs/testing.md` names the two tests of the Undo.

## The choice between the two ways of the issue

- **Chosen: a version that does not depend on the order of the features.** It holds for every feature, also for one that a later setting brings, and for an imported object, whose features stand in the order in which they were set.
- **Not chosen: a fixed place for each feature.** For a list in any other order, as of an imported file or of an object that was edited before this change, the feature would come back at another place than it had.
- **Not chosen: an inverse that carries the list as it was stored.** It adds to the contract of the operations and would let each of them write any feature.

What was weighed:

- **Stored data:** a version is computed from the stored triples and stored nowhere, so nothing is migrated.
- **A client that read before an update:** the features are numbered in the hash as the mapping numbers them, so an object with at most one feature, or with its features in the order of their names, keeps its version. Another object, and the content of a model that holds one, gets another version: a page that was opened before the update meets one conflict on its next edit of that object, and the Undo of an edit of it, or of an import, from before the update is refused. An import that is undone over the update could also be refused for the capacity of the dataset, as its proof (#488) names the version of the content; only a content above the capacity budget needs that proof.
- **Files:** the order of the features in an export is the stored one, as before.

## The other lists of an object

- **Properties:** their order is the user's and stays in the version. `addProperty`, `removeProperty`, and `moveProperty` name the place in their inverse; `sortProperties`, `setProperties`, and the change of keys across the model carry the whole list. `properties.test.ts` and `property-key-operations.test.ts` hold the version after each, and the property test now does for the first two.
- **Bendpoints:** `setBendpoints` carries the whole list. Their order stays in the version.
- **The specializations of a concept:** stored without an order (ADR-0007).
- **The features of a specialization:** the inverse of its delete carries them in their order.
- **The metadata entries of a model:** only an import and its inverse write them, whole.
- **The objects in a folder, a view, or a figure, and the connections of a figure:** their places are their own, and the inverses name them. The property test holds their versions too. See the limitation below for an import.

## Tests

- `apps/app-api/test/undo-versions.test.ts` (new): values set, the first set back to its default, and each edit taken back and made again with the version of every object from before each time, for a format, a label expression, an ARM setting, and a default colour with an ARM setting after it; the same for an imported object with its features in an order of its own, whose export keeps that order; and the Undo of an import before such edits. Six of its seven cases fail without the fix; the seventh holds the order of an export.
- `apps/app-api/test/versions.test.ts`: the version is the same in every order of the features; it differs by a value, a name, and the order of two features of one name; it follows the order of properties and bendpoints; and it is the plain hash of the triples for features in the order of their names.
- `apps/app-api/test/operations-undo.property.test.ts` draws `setArmSettings`, `setAppearanceDefaults`, `setLabelExpression`, and the formats that are stored as features, over a model whose features stand in an order of their own. After each inverse, every object has the version from before its operation. The features are compared by their names, as their order is what an inverse may leave different; every other triple is compared as before.
- `packages/model-rdf/test/iris.test.ts`: the two new functions, also for a model and an object with the ID `feature`.
- Mutations: the features of components left in their stored order, and those of the model, each fail the property test and the written cases. `scripts/lib/mutants.mjs` has the whole rule as a mutant (`version-follows-feature-order`), which is killed.

## Archi

Nothing ported. `FeaturesEList.putString` of Archi adds a feature that comes back at the end of the list as well.

## Validation

- `pnpm check` passes, its parts run side by side: 10,043 unit and component tests (4 skipped) and the 32 of the performance suite. In a first run `reads-at-once.test.ts` counted 24 round trips for 25 under load; it passes alone, three times out of three, and in the second run.
- The cost of a version, measured once on 400,000 synthetic triples of which three in five are of features: about 1 to 1.7 s for the content of the model against 0.5 to 1.6 s before, and 4.7 to 7.2 s against 3.8 to 6.4 s for 20,000 objects, on a busy machine.
- Not run: the smoke suite and the GUI suite, which the pull request's CI runs on Trilibre's `main`. No smoke step and no GUI flow computes a version itself or reads the place of a feature, so none had to change. No stack was started, so there is no Trilibre commit to name.

## Known limitations and follow-up

- An inverse writes a value in the form that the app-api gives it. A feature that a file holds in another form (a default written out, a colour of an appearance default in capitals, a second feature of one setting) does not come back in that form, so the object does not get its earlier version. This app-api writes no such feature. Archi can: a Grouping with a solid line that gets another type keeps the line style as a default written out. It is issue [#705](https://github.com/SynArch-NL/WebArchi/issues/705).
- An import into a model, and its Undo, number the places in every list anew. An object after a gap that a delete or a move left then has another place and another version, and the Undo of an edit of it from before the import is refused. That is not about the order of a list and was so before. It is issue [#705](https://github.com/SynArch-NL/WebArchi/issues/705) too.
