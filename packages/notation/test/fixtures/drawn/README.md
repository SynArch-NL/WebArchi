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

The 85 files take 359 KiB together: 61 of the elements (116 KiB), 5 of the other objects (8 KiB), 2 of the connections (7 KiB), and 17 views (228 KiB, the largest 31 KiB).

## What the review found (2026-12-04)

Frozen is what the notation draws, not what is right: before freezing, each drawing was looked at beside the image that Archi 5.5 drew of the same thing (`tests/gui/fixtures/archi-5.5/`), drawn by headless Chromium from the same scene and enlarged, with the pixels marked that differ under the rule of the pixel comparison (`docs/testing.md`: a pixel differs when the other image has no pixel at or next to its place within 24 per colour channel). Those images are of Archi 5.5, while the notation is ported from the pinned Archi source (`archi-master/`, Archi 5.10), and Archi changed how it draws several figures between the two; which of the two is the reference is open (#389). The last column says what the review found:

- **as Archi**: nothing differs but the text, which another font draws, and single pixels on curves and slanted lines.
- **as the pinned source:** differs from Archi 5.5's image where Archi's source changed after 5.5, and the drawing follows the pinned source; the row names what differs and the class that shows it. This is shown from the source and its arithmetic at 120 by 55, not from an image that Archi 5.10 drew.
- **deviates (#n):** differs by more than the above, and the pinned source does not explain it or was not checked for it; the issue holds the work. The drawing is frozen as it is, so that a change to it shows; it is not confirmed as right. The fix of a deviation freezes the file again and changes its row. A row with both kinds of difference carries both parts.
- **no reference:** Archi 5.5's images do not hold it; what was looked at instead.

The elements were compared in the kitchen sink's element views, at 120 by 55 with the same names; an icon's place was measured as the box of its dark pixels and the shift that matches Archi's best. A view of the demo model was compared with Archi's image of it as a whole, with a fallback font and the estimated measure; no command of the repository repeats that comparison, so the rows record what it found, not a measurement (the measurements with Archi's font are those of `pnpm compare:archi`, in `docs/measurements/iteration08-archi-images.md`).

### Elements

Each file holds figure 1 (the box with the icon), figure 2 (the element's own shape), and the icon as a legend draws it, filled; the junction's file holds its two types.

| File | Element | Finding |
| --- | --- | --- |
| `elements/Resource.svg` | Resource | as the pinned source: the right edge of figure 2's body lies about 2 px from Archi 5.5's, the nub being a twelfth of the width (`ResourceFigure`) where Archi 5.5's was a tenth |
| `elements/Capability.svg` | Capability | as Archi |
| `elements/ValueStream.svg` | Value Stream | as Archi |
| `elements/CourseOfAction.svg` | Course Of Action | as the pinned source: icon 1 px below Archi 5.5's, at the icon origin of `CourseOfActionFigure` |
| `elements/BusinessActor.svg` | Business Actor | as Archi |
| `elements/BusinessRole.svg` | Business Role | as Archi |
| `elements/BusinessCollaboration.svg` | Business Collaboration | as the pinned source: figure 2's left circle lies about 2 px inside Archi 5.5's on its left, the rectangle shrunk by half the line width and computed in floats (`CollaborationFigure`) |
| `elements/BusinessInterface.svg` | Business Interface | as the pinned source: icon 2 px above Archi 5.5's, at the icon origin of `InterfaceFigure` |
| `elements/BusinessProcess.svg` | Business Process | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `ProcessFigure` |
| `elements/BusinessFunction.svg` | Business Function | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `FunctionFigure` |
| `elements/BusinessInteraction.svg` | Business Interaction | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `InteractionFigure`; the straight edges of figure 2's halves lie 1 to 2 px from Archi 5.5's, the rectangle shrunk by half the line width and computed in floats (`InteractionFigure`) |
| `elements/BusinessEvent.svg` | Business Event | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `EventFigure` |
| `elements/BusinessService.svg` | Business Service | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ServiceFigure` |
| `elements/BusinessObject.svg` | Business Object | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ObjectFigure` |
| `elements/Contract.svg` | Contract | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ContractFigure` |
| `elements/Representation.svg` | Representation | deviates (#391): icon's lines grey where Archi 5.5's are black (37 dark pixels against 55) |
| `elements/Product.svg` | Product | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ProductFigure` |
| `elements/ApplicationComponent.svg` | Application Component | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ApplicationComponentFigure` |
| `elements/ApplicationCollaboration.svg` | Application Collaboration | as the pinned source: figure 2's left circle lies about 2 px inside Archi 5.5's on its left, the rectangle shrunk by half the line width and computed in floats (`CollaborationFigure`) |
| `elements/ApplicationInterface.svg` | Application Interface | as the pinned source: icon 2 px above Archi 5.5's, at the icon origin of `InterfaceFigure` |
| `elements/ApplicationFunction.svg` | Application Function | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `FunctionFigure` |
| `elements/ApplicationInteraction.svg` | Application Interaction | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `InteractionFigure`; the straight edges of figure 2's halves lie 1 to 2 px from Archi 5.5's, the rectangle shrunk by half the line width and computed in floats (`InteractionFigure`) |
| `elements/ApplicationProcess.svg` | Application Process | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `ProcessFigure` |
| `elements/ApplicationEvent.svg` | Application Event | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `EventFigure` |
| `elements/ApplicationService.svg` | Application Service | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ServiceFigure` |
| `elements/DataObject.svg` | Data Object | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ObjectFigure` |
| `elements/Node.svg` | Node | as Archi |
| `elements/Device.svg` | Device | as Archi |
| `elements/SystemSoftware.svg` | System Software | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `SystemSoftwareFigure` |
| `elements/TechnologyCollaboration.svg` | Technology Collaboration | as the pinned source: figure 2's left circle lies about 2 px inside Archi 5.5's on its left, the rectangle shrunk by half the line width and computed in floats (`CollaborationFigure`) |
| `elements/TechnologyInterface.svg` | Technology Interface | as the pinned source: icon 2 px above Archi 5.5's, at the icon origin of `InterfaceFigure` |
| `elements/Path.svg` | Path | deviates (#391): icon heavier than Archi 5.5's (66 dark pixels against 26); as the pinned source: its place, 2 px above Archi 5.5's, at the icon origin of `PathFigure` |
| `elements/CommunicationNetwork.svg` | Communication Network | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `CommunicationNetworkFigure` |
| `elements/TechnologyFunction.svg` | Technology Function | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `FunctionFigure` |
| `elements/TechnologyProcess.svg` | Technology Process | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `ProcessFigure` |
| `elements/TechnologyInteraction.svg` | Technology Interaction | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `InteractionFigure`; the straight edges of figure 2's halves lie 1 to 2 px from Archi 5.5's, the rectangle shrunk by half the line width and computed in floats (`InteractionFigure`) |
| `elements/TechnologyEvent.svg` | Technology Event | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `EventFigure` |
| `elements/TechnologyService.svg` | Technology Service | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ServiceFigure` |
| `elements/Artifact.svg` | Artifact | as Archi |
| `elements/Equipment.svg` | Equipment | as the pinned source: the teeth of figure 2's gears differ from Archi 5.5's in places, the gears drawn in the bounds shrunk by 2 (`EquipmentFigure`) |
| `elements/Facility.svg` | Facility | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `FacilityFigure` |
| `elements/DistributionNetwork.svg` | Distribution Network | deviates (#391): icon's double arrow differs in weight and shape from Archi 5.5's (48 dark pixels against 68) |
| `elements/Material.svg` | Material | as the pinned source: figure 2's left corner lies about 2 px inside Archi 5.5's, the rectangle shrunk by half the line width (`MaterialFigure`) |
| `elements/Stakeholder.svg` | Stakeholder | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `StakeholderFigure` |
| `elements/Driver.svg` | Driver | deviates (#391): icon heavier than Archi 5.5's (118 dark pixels against 70); as the pinned source: its place, 1 px right of Archi 5.5's, at the icon origin of `DriverFigure` |
| `elements/Assessment.svg` | Assessment | as Archi |
| `elements/Goal.svg` | Goal | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `GoalFigure` |
| `elements/Outcome.svg` | Outcome | deviates (#391): the feathers of figure 2's arrow differ from Archi 5.5's; as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `OutcomeFigure` |
| `elements/Principle.svg` | Principle | as Archi |
| `elements/Requirement.svg` | Requirement | as Archi |
| `elements/Constraint.svg` | Constraint | as Archi |
| `elements/Meaning.svg` | Meaning | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `MeaningFigure`; figure 2's cloud is 87 px wide where Archi 5.5's spans 114 of 120, drawn in a box of ratio 5 to 3 (`MeaningFigure`) where Archi 5.5 drew in the whole bounds |
| `elements/Value.svg` | Value | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `ValueFigure` |
| `elements/WorkPackage.svg` | Work Package | as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `WorkPackageFigure` |
| `elements/Deliverable.svg` | Deliverable | deviates (#391): icon's lines grey where Archi 5.5's are black (13 dark pixels against 42) |
| `elements/ImplementationEvent.svg` | Implementation Event | as the pinned source: icon 1 px above Archi 5.5's, at the icon origin of `EventFigure` |
| `elements/Plateau.svg` | Plateau | deviates (#391): icon's bars grey where Archi 5.5's are black (33 dark pixels against 72); as the pinned source: its place, 1 px right of Archi 5.5's, at the icon origin of `PlateauFigure` |
| `elements/Gap.svg` | Gap | as the pinned source: figure 2's lines lie 1 to 2 px from Archi 5.5's where they cross the circle on the left, the rectangle shrunk by half the line width (`GapFigure`) |
| `elements/Location.svg` | Location | as Archi |
| `elements/Grouping.svg` | Grouping | deviates (#391): the dashes of the border of both figures start elsewhere than Archi 5.5's; as the pinned source: icon 1 px right of Archi 5.5's, at the icon origin of `GroupingFigure` |
| `elements/Junction.svg` | Junction, and and or | as Archi (the and junction; Archi's images hold no or junction, which was looked at alone: an open circle) |

### Other objects

| File | Object | Finding |
| --- | --- | --- |
| `objects/group.svg` | A group, 200 by 100 | as Archi (compared in the kitchen sink's views and the demo model's; the width of its tab follows the measured name) |
| `objects/note.svg` | A note, 185 by 80 | as Archi (compared in the formatting model's Connections view) |
| `objects/view-reference.svg` | A view reference, 120 by 55 | as Archi (compared in the demo model's Archimate View) |
| `objects/legend.svg` | A legend of an actor, a process, and a serving relationship | no reference: Archi 5.5 draws no legends; looked at alone: the three entries with their icons and names |
| `objects/legend-relationships.svg` | A legend of an actor, a process, and one relationship of each of the eleven types | no reference: Archi 5.5 draws no legends; looked at alone: the thirteen entries with their icons and names, each relationship's icon as its connection's decoration |

### Connections

Each file holds one connection per row, 160 long between two notes, in a part named after its kind.

| File | Connections | Finding |
| --- | --- | --- |
| `connections/relationships.svg` | Every relationship, the access relationship in its four types, the association plain and directed, an influence with a label | as Archi (the ends compared in the kitchen sink's Relationships view and the demo model's views; the label's place follows the measured text) |
| `connections/plain.svg` | The plain connection: solid, dashed, dotted, each arrow at each end, and dashed with two arrows | as Archi (the line styles and the three arrows compared in the formatting model's Connections view) |

### Views of the demo model

`views/archisurance/<view ID>.svg`: the view as `drawScene` draws it, in the area that Archi exports (`imageBounds`).

| File | View | Finding |
| --- | --- | --- |
| `views/archisurance/16fe3cf9.svg` | Goal and Principle View | as Archi |
| `views/archisurance/3641.svg` | Archimate View | as Archi |
| `views/archisurance/3698.svg` | Organisation Structure View | as Archi |
| `views/archisurance/3722.svg` | Business Function View | deviates (#392): parts of its slanted and dashed connections differ from Archi's by more than a pixel |
| `views/archisurance/3761.svg` | Business Process View | deviates (#392): parts of its slanted and dashed connections differ from Archi's by more than a pixel |
| `views/archisurance/3821.svg` | Information Structure View | deviates (#392): parts of its slanted connections differ from Archi's by more than a pixel |
| `views/archisurance/3865.svg` | Application Behaviour View | as Archi |
| `views/archisurance/3893.svg` | Technical Infrastructure View | deviates (#392): the slanted edge at the lower right corner of its nodes differs from Archi's |
| `views/archisurance/3944.svg` | Application Structure View | as Archi |
| `views/archisurance/3965.svg` | Organisation Tree View | deviates (#392): parts of its slanted connections differ from Archi's by more than a pixel |
| `views/archisurance/3999.svg` | Business Product View | as Archi |
| `views/archisurance/4025.svg` | Service Realisation View | as Archi |
| `views/archisurance/4056.svg` | Layered View | deviates (#392): parts of its slanted connections, and the slanted edge at the lower right corner of its nodes, differ from Archi's |
| `views/archisurance/4165.svg` | Actor Cooperation view | deviates (#392): parts of its slanted and dashed connections differ from Archi's by more than a pixel |
| `views/archisurance/4224.svg` | Business Cooperation View | deviates (#392): parts of one slanted connection differ from Archi's by more than a pixel |
| `views/archisurance/4279.svg` | Application Cooperation View | deviates (#392): parts of its slanted connections differ from Archi's by more than a pixel |
| `views/archisurance/4318.svg` | Implementation and Installation View | as Archi |
