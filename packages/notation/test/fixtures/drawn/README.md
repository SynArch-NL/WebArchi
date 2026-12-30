# The frozen drawings of the notation

What `packages/notation` draws, frozen as files (issue #293): `test/drawn.test.ts` draws each again and compares it with its file, in `pnpm check`, so that a change to one point of a figure, to one icon, to an end of a connection, or to the order in which a view paints fails a test. `test/drawn/drawings.ts` makes the drawings.

Update these files only deliberately, in a reviewable commit:

```bash
node packages/notation/test/drawn/freeze-drawings.ts
```

No test run writes them. After freezing, look at every file that changed (each is an SVG document that a browser and a review of the pull request show as an image), and bring the tables below up to date in the same commit: `drawn.test.ts` fails when a file has no row, or a row no file.

## Their form

- **A standalone SVG document per drawing**, one element on a line, indented by its depth, so that a difference reads as text and shows as an image.
- **No font of the machine.** Text is measured with the notation's `ESTIMATED_MEASURE`, the arithmetic estimate from a sans-serif font's metrics with which a server draws a view's image; a browser measures with its own font and may break a label elsewhere. The files name the font (Segoe UI, Archi's default) and do not hold it.
- **No floating-point noise.** Every number is rounded to three decimals, also inside path data, points, and transforms.
- **No IDs of a run.** The IDs in the markup come from the IDs in the demo model's file and from the small views that `drawings.ts` builds.
- **Not frozen** (#393): every element is drawn at one size, 120 by 55, with its text centred, so a figure at another size or with another text alignment is not held (the branches of `figurePosition` for a figure taller than its ratio and for left-aligned text, Material's width in a tall box); nor is a label placed beside its connection; nor the formats of an object (gradients, opacity, line styles, fonts), the ghosting by a viewpoint, images, curves and line jumps beyond what the demo model's views hold, Manhattan routing, and what the browser's engine adds (selection, handles, the grid). A change to any of these passes `pnpm check`.

The 85 files take 360 KiB together: 61 of the elements (116 KiB), 5 of the other objects (8 KiB), 2 of the connections (8 KiB), and 17 views (228 KiB, the largest 31 KiB).

## What the review found (2026-12-29)

Frozen is what the notation draws, not what is right. Each drawing was looked at beside the image that Archi 5.12.1 drew of the same thing (`tests/gui/fixtures/archi-images/`), the release that is also the pinned source (`archi-master/`, ADR-0001). It was drawn by headless Chromium from the same scene, with the same font, and enlarged. The pixels were marked that differ under the rule of the pixel comparison (`docs/testing.md`: a pixel differs when the other image has no pixel at or next to its place within 24 per colour channel).

The review before it (2026-12-04, #293) compared with the images of Archi 5.5, which draws several figures otherwise than the source that the notation is ported from. With both from one release (#389), 43 of the 48 elements that differed then no longer do, nor does any of the nine views. The last column says what the review found:

- **as Archi**: every line, curve, and fill lies on the pixels where Archi's lies. What differs is the text, and how the two renderers smooth an edge: Archi's (cairo) draws slanted lines, curves, and corners a little heavier than the browser's.
- **as the pinned source:** differs from Archi's image, and the source of the same release gives the reason; the row names the class that shows it. No row has this now.
- **deviates (#n):** differs by more than the above, and the pinned source does not explain it or was not checked for it; the issue holds the work. The drawing is frozen as it is, so that a change to it shows; it is not confirmed as right. The fix of a deviation freezes the file again and changes its row.
- **no reference:** Archi's images do not hold it; what was looked at instead.

The five elements that deviate do so by half a pixel, for two reasons:

- **In Archi's image, a line of 1 or 1.2 px lies on the middle of a pixel, and a line of 1.5 or 2 px, or a filled shape, on the edge between two.** The notation moves both by half a pixel, which is right for the first kind only: in the icons of Course Of Action, Path, Work Package, and Plateau (`packages/notation/src/icons.ts`), and in figure 2 of Work Package, whose filled arrow head moves with its line (`packages/notation/src/element-figures.ts`).
- **Archi clips a figure to its bounds.** The lower line of Contract's figure 2 is drawn on the bounds, and ends half a pixel past their right side in the notation (`packages/notation/src/element-figures.ts`). The Business Product View has such a contract, so it deviates too.

What else differs from Archi's images shows in no file here: the arrow head of a wide connection and a line of two pixels (#390), which none holds; and the fill of a figure, which lies half a pixel off behind a translucent or dashed line (#390). Only the grouping has such a line here, a dashed one, and its fill is white.

The elements were compared in the kitchen sink's element views, at 120 by 55 with the same names; an icon's place was measured as the box of its dark pixels. A view of the demo model was compared with Archi's image of it as a whole. No command of the repository repeats this per element, so the rows record what it found; the measurements of whole views are those of `pnpm compare:archi`, in `docs/measurements/iteration08-archi-images.md`.

### Elements

Each file holds figure 1 (the box with the icon), figure 2 (the element's own shape), and the icon as a legend draws it, filled; the junction's file holds its two types.

| File | Element | Finding |
| --- | --- | --- |
| `elements/Resource.svg` | Resource | as Archi |
| `elements/Capability.svg` | Capability | as Archi |
| `elements/ValueStream.svg` | Value Stream | as Archi |
| `elements/CourseOfAction.svg` | Course Of Action | deviates (#391): the icon's arrow, a line of 2 px and a filled head, lies half a pixel right of and below Archi's; its target is as Archi's |
| `elements/BusinessActor.svg` | Business Actor | as Archi |
| `elements/BusinessRole.svg` | Business Role | as Archi |
| `elements/BusinessCollaboration.svg` | Business Collaboration | as Archi |
| `elements/BusinessInterface.svg` | Business Interface | as Archi |
| `elements/BusinessProcess.svg` | Business Process | as Archi |
| `elements/BusinessFunction.svg` | Business Function | as Archi |
| `elements/BusinessInteraction.svg` | Business Interaction | as Archi |
| `elements/BusinessEvent.svg` | Business Event | as Archi |
| `elements/BusinessService.svg` | Business Service | as Archi |
| `elements/BusinessObject.svg` | Business Object | as Archi |
| `elements/Contract.svg` | Contract | deviates (#391): the lower line of figure 2 ends half a pixel past the right side of the figure, where Archi clips it; its icon and the rest of the figure are as Archi's |
| `elements/Representation.svg` | Representation | as Archi |
| `elements/Product.svg` | Product | as Archi |
| `elements/ApplicationComponent.svg` | Application Component | as Archi |
| `elements/ApplicationCollaboration.svg` | Application Collaboration | as Archi |
| `elements/ApplicationInterface.svg` | Application Interface | as Archi |
| `elements/ApplicationFunction.svg` | Application Function | as Archi |
| `elements/ApplicationInteraction.svg` | Application Interaction | as Archi |
| `elements/ApplicationProcess.svg` | Application Process | as Archi |
| `elements/ApplicationEvent.svg` | Application Event | as Archi |
| `elements/ApplicationService.svg` | Application Service | as Archi |
| `elements/DataObject.svg` | Data Object | as Archi |
| `elements/Node.svg` | Node | as Archi |
| `elements/Device.svg` | Device | as Archi |
| `elements/SystemSoftware.svg` | System Software | as Archi |
| `elements/TechnologyCollaboration.svg` | Technology Collaboration | as Archi |
| `elements/TechnologyInterface.svg` | Technology Interface | as Archi |
| `elements/Path.svg` | Path | deviates (#391): the icon lies half a pixel right of and below Archi's, its lines being 1.5 px wide |
| `elements/CommunicationNetwork.svg` | Communication Network | as Archi |
| `elements/TechnologyFunction.svg` | Technology Function | as Archi |
| `elements/TechnologyProcess.svg` | Technology Process | as Archi |
| `elements/TechnologyInteraction.svg` | Technology Interaction | as Archi |
| `elements/TechnologyEvent.svg` | Technology Event | as Archi |
| `elements/TechnologyService.svg` | Technology Service | as Archi |
| `elements/Artifact.svg` | Artifact | as Archi |
| `elements/Equipment.svg` | Equipment | as Archi |
| `elements/Facility.svg` | Facility | as Archi |
| `elements/DistributionNetwork.svg` | Distribution Network | as Archi |
| `elements/Material.svg` | Material | as Archi |
| `elements/Stakeholder.svg` | Stakeholder | as Archi |
| `elements/Driver.svg` | Driver | as Archi |
| `elements/Assessment.svg` | Assessment | as Archi |
| `elements/Goal.svg` | Goal | as Archi |
| `elements/Outcome.svg` | Outcome | as Archi |
| `elements/Principle.svg` | Principle | as Archi |
| `elements/Requirement.svg` | Requirement | as Archi |
| `elements/Constraint.svg` | Constraint | as Archi |
| `elements/Meaning.svg` | Meaning | as Archi |
| `elements/Value.svg` | Value | as Archi |
| `elements/WorkPackage.svg` | Work Package | deviates (#391): the filled arrow head lies half a pixel right of and below Archi's, in the icon and in figure 2; the line of both is as Archi's |
| `elements/Deliverable.svg` | Deliverable | as Archi |
| `elements/ImplementationEvent.svg` | Implementation Event | as Archi |
| `elements/Plateau.svg` | Plateau | deviates (#391): the icon's bars lie half a pixel below Archi's and so are grey at their edges, their lines being 2 px wide |
| `elements/Gap.svg` | Gap | as Archi |
| `elements/Location.svg` | Location | as Archi |
| `elements/Grouping.svg` | Grouping | as Archi |
| `elements/Junction.svg` | Junction, and and or | as Archi (the and junction in the kitchen sink's element view, the or junction in its Relationships view) |

### Other objects

| File | Object | Finding |
| --- | --- | --- |
| `objects/group.svg` | A group, 200 by 100 | as Archi (compared in the kitchen sink's views and the demo model's; the width of its tab follows the measured name) |
| `objects/note.svg` | A note, 185 by 80 | as Archi (compared in the formatting model's Connections view) |
| `objects/view-reference.svg` | A view reference, 120 by 55 | as Archi (compared in the demo model's Archimate View) |
| `objects/legend.svg` | A legend of an actor, a process, and a serving relationship | as Archi (its icons and names compared in the legend of the kitchen sink's Appearance view, which has twelve entries and no relationship; the relationship's entry was looked at alone) |
| `objects/legend-relationships.svg` | A legend of an actor, a process, and one relationship of each of the eleven types | no reference: no legend in Archi's images lists a relationship; looked at alone: the thirteen entries with their icons and names, each relationship's icon as its connection's decoration |

### Connections

Each file holds one connection per row, 160 long between two notes, in a part named after its kind.

| File | Connections | Finding |
| --- | --- | --- |
| `connections/relationships.svg` | Every relationship, the access relationship in its four types, the association plain and directed, and the influence twice: with a name and its strength behind it, and with a strength alone, which begins behind the space that Archi puts before it (#654) | as Archi (the ends and the strength alone compared in the kitchen sink's Relationships view, the ends in the demo model's views too; a name with a strength is in none of Archi's images and follows the pinned source, `InfluenceConnectionFigure`; the label's place follows the measured text) |
| `connections/plain.svg` | The plain connection: solid, dashed, dotted, each arrow at each end, and dashed with two arrows | as Archi (the line styles and the three arrows compared in the formatting model's Connections view) |

### Views of the demo model

`views/archisurance/<view ID>.svg`: the view as `drawScene` draws it, in the area that Archi exports (`imageBounds`).

| File | View | Finding |
| --- | --- | --- |
| `views/archisurance/16fe3cf9.svg` | Goal and Principle View | as Archi |
| `views/archisurance/3641.svg` | Archimate View | as Archi |
| `views/archisurance/3698.svg` | Organisation Structure View | as Archi |
| `views/archisurance/3722.svg` | Business Function View | as Archi |
| `views/archisurance/3761.svg` | Business Process View | as Archi |
| `views/archisurance/3821.svg` | Information Structure View | as Archi |
| `views/archisurance/3865.svg` | Application Behaviour View | as Archi |
| `views/archisurance/3893.svg` | Technical Infrastructure View | as Archi |
| `views/archisurance/3944.svg` | Application Structure View | as Archi |
| `views/archisurance/3965.svg` | Organisation Tree View | as Archi |
| `views/archisurance/3999.svg` | Business Product View | deviates (#391): the lower line of its contract, Travel Insurance Policy, ends half a pixel past the right side of the figure; the rest is as Archi's |
| `views/archisurance/4025.svg` | Service Realisation View | as Archi |
| `views/archisurance/4056.svg` | Layered View | as Archi |
| `views/archisurance/4165.svg` | Actor Cooperation view | as Archi |
| `views/archisurance/4224.svg` | Business Cooperation View | as Archi |
| `views/archisurance/4279.svg` | Application Cooperation View | as Archi |
| `views/archisurance/4318.svg` | Implementation and Installation View | as Archi |
