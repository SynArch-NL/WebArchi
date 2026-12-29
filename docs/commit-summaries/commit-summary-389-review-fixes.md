# Commit summary: the review fixes of the newest release of Archi as the reference (#389)

Refs #389; the review of its pull request, #653.

## Scope

The agent's own review of the pull request: two reviewers, one for correctness and one for security, tests, and documentation, and a refutation of each finding. They gave 13 candidates, two of them the same as another. The other 11 held, and none was refuted. Eight are fixed whole. For the other three, on the fill of a figure and on the drawings of Contract and Work Package, the texts are corrected and the drawing stays as it is, with an issue.

## The findings

| Finding | What changed |
| --- | --- |
| The fill of a figure with a line of width 3 lies half a pixel off, while the summary said that Archi's offset is taken over | The first commit summary and the measurements say what is taken over and what is not. The drawing stays: #390 |
| Images that Archi places in the bounds of a figure lie a pixel right and down at a line width of 3, and did not here | Fixed, below |
| The lower line of Contract's figure 2 sticks out of the figure, and the index said "as Archi" | The rows of Contract and of the Business Product View, the counts, and the reason. The drawing stays: #391 |
| The arrow head of Work Package's figure 2 lies half a pixel off too, and the index said "in the icon only" | The row and the reason. The drawing stays: #391 |
| Nothing tied the images to the content of the models, the recipe, and the release | Fixed, below |
| `pnpm make:archi-images` stopped at a model without a folder of images, after it had replaced others | Fixed, below |
| The reason not to take over Archi's previews in a dark theme was wrong: WebArchi has a dark theme | The row of `9826e95b7` in the first commit summary. The touch shell's previews are #655 |
| The header of `draw.ts` and the notices named a method that `DiagramImageFactory` does not have | `getFigureBounds` in both |
| ADR-0001 called the content of the first zip copy identical to the submodule | It is that of the first pin |
| The measurements' first sentence named Archi 5.5 for all of them | It names both releases, and so do the lines on the machine and on the renderer |
| What stays open had no issue, or one that did not name it | The strength of an influence is #654; #390 and #391 name the rest. The first commit summary, the index, and the measurements refer to them; the index says that what #390 and #654 are about shows in no frozen drawing |

Three statements in the first commit summary were factually wrong and are corrected there: what is taken over of the offset, how many elements and views are as Archi, and the reason in the row of `9826e95b7`. Its follow-up names the issues that exist now.

## Main changes

### Images in the bounds of a figure

`applyLineWidthOffset` of Archi moves everything that a figure draws after it, by 1 pixel at a line width of 3. The first workset did that for an image in the rectangle of the outline (`imageRect`). An image in the whole bounds, and the clip of an image in an area of its own, stayed.

- **`movedBounds`** (`packages/notation/src/figure-parts.ts`) gives the bounds as Archi moves them. A line of 1 or 2 pixels, a figure without an outline, and a figure too small for the offset move nothing.
- **It is used** by every figure whose class in Archi calls `applyLineWidthOffset` and then draws its image in `getBounds()`, or clips it to them:
  - the rounded boxes, the octagons, and the grouping (`RoundedRectangleFigureDelegate`, `AbstractMotivationFigure`, `GroupingFigure`), a group in both borders, and a note with a dog-ear (`GroupFigure`, `NoteFigure`);
  - the own figures of a process, a service, an event, a function, a node, a device, an application component, a role, a stakeholder, a representation, a deliverable, an artifact, a facility, a requirement, a constraint, a value, a resource, a capability, and a value stream.
- **The other own figures** draw on their bounds without that call, in Archi too, and move nothing: actor, collaboration, interface, interaction, system software, the networks and the path, equipment, material, driver, assessment, goal, outcome, principle, meaning, course of action, work package, plateau, gap, and location.

This is read from Archi's source: no reference model has such an object, so no image of Archi shows it, and no frozen drawing changes.

### What the images were drawn from

- **`tests/gui/fixtures/archi-images/drawn-from.json`** holds the release of Archi, and a SHA-256 of every reference model, of every file of the recipe, of the fonts, and of every image. `pnpm make:archi-images` writes it, from the files that it gives to the build.
- **`scripts/lib/archi-images.test.mjs`** compares it with the files as they are. It also compares the release exactly, in the README too. The hashes are the same on every system, as `.gitattributes` gives a text file LF everywhere.
- **The command** looks whether every view has its image before it changes a folder, and makes the folder of a new model. That part is a function of its own (`replaceImages`), with tests.
- ADR-0001, `docs/testing.md`, and the README of the images say what the test holds.

A change of the recipe, also of a comment in it, now asks for the command. When nothing that the build gets has changed, Docker answers from its cache.

## Tests

- `packages/notation/test/images.test.ts`: where the image lies at each line width, for both figures of all 60 elements with one, and for a group and a note in every position.
- `scripts/lib/archi-images.test.mjs`: the record against the models, the recipe, the fonts, the images, and the release; the replacing of images, with a new model, and with an image too few or too many.

With each of these changes, at least one of them fails: the bounds not moved, or moved at a width of 2 too; one own figure, the clip of a node, or a note left out; an element of a reference model given another size; an image exchanged for another; "5.12.10" in the README; another release, or an empty line, in the recipe; a folder replaced before the next is looked at; and a new model's folder not made.

## Validation

- **`pnpm check`** passes: 454 test files with 8,854 tests passed and 2 skipped, and the 32 performance tests.
- **`pnpm make:archi-images`** was run to write the record, and no image changed. Nothing that the build gets had changed since the images were drawn, so Docker answered it from its cache.
- **Not run:** the smoke suite, which runs in the pull request's CI, and `pnpm compare:archi` (#388). No stack was started in this round, so there is no Trilibre commit to name; the first commit summary has that of its smoke run.

## Known limitations and follow-up

- **#390:** the fill of a figure, the arrow head of a wide connection, the place of a line of two pixels, and the height of the formatting model's Connections view.
- **#391:** the icons of Path, Plateau, Course Of Action, and Work Package, and figure 2 of Work Package and of Contract.
- **#654:** the strength of an influence in its label. **#655:** the previews of the figures in the touch shell's dark theme.
