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
- **Not frozen:** the formats of an object (gradients, opacity, line styles, fonts), the ghosting by a viewpoint, images, curves and line jumps beyond what the demo model's views hold, Manhattan routing, and what the browser's engine adds (selection, handles, the grid).

The 84 files take 355 KiB together: 61 of the elements (116 KiB), 4 of the other objects (4 KiB), 2 of the connections (7 KiB), and 17 views (228 KiB, the largest 31 KiB).

## What the review found (2026-12-04)

Frozen is what the notation draws, not what is right: before freezing, each drawing was looked at beside the image that Archi 5.5 drew of the same thing (`tests/gui/fixtures/archi-5.5/`), drawn by headless Chromium from the same scene and enlarged, with the pixels marked that differ under the rule of the pixel comparison (`docs/testing.md`: a pixel differs when the other image has no pixel at or next to its place within 24 per colour channel). The last column says what that found:

- **as Archi**: nothing differs but the text, which another font draws, and single pixels on curves and slanted lines.
- **deviates:** what differs by more than that. The drawing is frozen as it is, so that a change to it shows; it is not confirmed as right. The fix of a deviation freezes the file again and changes its row.
- **no reference:** Archi 5.5's images do not hold it; what was looked at instead.

The elements were compared in the kitchen sink's element views, at 120 by 55 with the same names; an icon's place was measured as the box of its dark pixels and the shift that matches Archi's best. A view of the demo model was compared with Archi's image of it; the share is of the view's drawn pixels that differ on the review's machine, text included, drawn with a fallback font and the estimated measure (the recorded measurements with Archi's font are in `docs/measurements/iteration08-archi-images.md`).

### Elements

Each file holds figure 1 (the box with the icon), figure 2 (the element's own shape), and the icon as a legend draws it, filled; the junction's file holds its two types.

| File | Element | Finding |
| --- | --- | --- |
| `elements/Resource.svg` | Resource | deviates: the right edge of figure 2's body lies about 2 px from Archi's |
| `elements/Capability.svg` | Capability | as Archi |
| `elements/ValueStream.svg` | Value Stream | as Archi |
| `elements/CourseOfAction.svg` | Course Of Action | deviates: icon 1 px below Archi 5.5's |
| `elements/BusinessActor.svg` | Business Actor | as Archi |
| `elements/BusinessRole.svg` | Business Role | as Archi |
| `elements/BusinessCollaboration.svg` | Business Collaboration | deviates: figure 2's left circle lies about 2 px inside Archi's on its left |
| `elements/BusinessInterface.svg` | Business Interface | deviates: icon 2 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/BusinessProcess.svg` | Business Process | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/BusinessFunction.svg` | Business Function | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/BusinessInteraction.svg` | Business Interaction | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source); the straight edges of figure 2's halves lie about 2 px from Archi's |
| `elements/BusinessEvent.svg` | Business Event | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/BusinessService.svg` | Business Service | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/BusinessObject.svg` | Business Object | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Contract.svg` | Contract | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Representation.svg` | Representation | deviates: icon's lines grey where Archi 5.5's are black (37 dark pixels against 55) |
| `elements/Product.svg` | Product | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/ApplicationComponent.svg` | Application Component | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/ApplicationCollaboration.svg` | Application Collaboration | deviates: figure 2's left circle lies about 2 px inside Archi's on its left |
| `elements/ApplicationInterface.svg` | Application Interface | deviates: icon 2 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/ApplicationFunction.svg` | Application Function | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/ApplicationInteraction.svg` | Application Interaction | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source); the straight edges of figure 2's halves lie about 2 px from Archi's |
| `elements/ApplicationProcess.svg` | Application Process | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/ApplicationEvent.svg` | Application Event | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/ApplicationService.svg` | Application Service | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/DataObject.svg` | Data Object | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Node.svg` | Node | as Archi |
| `elements/Device.svg` | Device | as Archi |
| `elements/SystemSoftware.svg` | System Software | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/TechnologyCollaboration.svg` | Technology Collaboration | deviates: figure 2's left circle lies about 2 px inside Archi's on its left |
| `elements/TechnologyInterface.svg` | Technology Interface | deviates: icon 2 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Path.svg` | Path | deviates: icon 2 px above Archi 5.5's and heavier (66 dark pixels against 26) |
| `elements/CommunicationNetwork.svg` | Communication Network | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/TechnologyFunction.svg` | Technology Function | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/TechnologyProcess.svg` | Technology Process | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/TechnologyInteraction.svg` | Technology Interaction | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source); the straight edges of figure 2's halves lie about 2 px from Archi's |
| `elements/TechnologyEvent.svg` | Technology Event | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/TechnologyService.svg` | Technology Service | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Artifact.svg` | Artifact | as Archi |
| `elements/Equipment.svg` | Equipment | deviates: the teeth of figure 2's gears differ from Archi's in places |
| `elements/Facility.svg` | Facility | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/DistributionNetwork.svg` | Distribution Network | deviates: icon's double arrow differs in weight and shape from Archi 5.5's (48 dark pixels against 68) |
| `elements/Material.svg` | Material | deviates: figure 2's left corner lies about 2 px inside Archi's |
| `elements/Stakeholder.svg` | Stakeholder | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Driver.svg` | Driver | deviates: icon 1 px right of Archi 5.5's and heavier (118 dark pixels against 70) |
| `elements/Assessment.svg` | Assessment | as Archi |
| `elements/Goal.svg` | Goal | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Outcome.svg` | Outcome | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source); the feathers of figure 2's arrow differ from Archi's |
| `elements/Principle.svg` | Principle | as Archi |
| `elements/Requirement.svg` | Requirement | as Archi |
| `elements/Constraint.svg` | Constraint | as Archi |
| `elements/Meaning.svg` | Meaning | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source); figure 2's cloud is narrower than Archi's, which spans the figure's width (87 px against 114 of 120) |
| `elements/Value.svg` | Value | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/WorkPackage.svg` | Work Package | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Deliverable.svg` | Deliverable | deviates: icon's lines grey where Archi 5.5's are black (13 dark pixels against 42) |
| `elements/ImplementationEvent.svg` | Implementation Event | deviates: icon 1 px above Archi 5.5's (its place is the icon origin of Archi's later source) |
| `elements/Plateau.svg` | Plateau | deviates: icon 1 px right of Archi 5.5's, its bars grey where Archi's are black (33 dark pixels against 72) |
| `elements/Gap.svg` | Gap | deviates: figure 2's lines lie 1 to 2 px from Archi's where they cross the circle on the left |
| `elements/Location.svg` | Location | as Archi |
| `elements/Grouping.svg` | Grouping | deviates: icon 1 px right of Archi 5.5's (its place is the icon origin of Archi's later source); the dashes of the border of both figures start elsewhere than Archi's |
| `elements/Junction.svg` | Junction, and and or | as Archi (the and junction; Archi's images hold no or junction, which was looked at alone: an open circle) |

### Other objects

| File | Object | Finding |
| --- | --- | --- |
| `objects/group.svg` | A group, 200 by 100 | as Archi (compared in the kitchen sink's views and the demo model's; the width of its tab follows the measured name) |
| `objects/note.svg` | A note, 185 by 80 | as Archi (compared in the formatting model's Connections view) |
| `objects/view-reference.svg` | A view reference, 120 by 55 | as Archi (compared in the demo model's Archimate View) |
| `objects/legend.svg` | A legend of an actor, a process, and a serving relationship | no reference: Archi 5.5 draws no legends; looked at alone: the three entries with their icons and names |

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
| `views/archisurance/16fe3cf9.svg` | Goal and Principle View | as Archi (3.10% of its drawing differs) |
| `views/archisurance/3641.svg` | Archimate View | as Archi (2.43% of its drawing differs) |
| `views/archisurance/3698.svg` | Organisation Structure View | as Archi (2.33% of its drawing differs) |
| `views/archisurance/3722.svg` | Business Function View | deviates: parts of its slanted and dashed connections differ from Archi's by more than a pixel (4.21% of its drawing differs) |
| `views/archisurance/3761.svg` | Business Process View | deviates: parts of its slanted and dashed connections differ from Archi's by more than a pixel (5.49% of its drawing differs) |
| `views/archisurance/3821.svg` | Information Structure View | deviates: parts of its slanted connections differ from Archi's by more than a pixel (9.25% of its drawing differs) |
| `views/archisurance/3865.svg` | Application Behaviour View | as Archi (4.28% of its drawing differs) |
| `views/archisurance/3893.svg` | Technical Infrastructure View | deviates: the slanted edge at the lower right corner of its nodes differs from Archi's (2.47% of its drawing differs) |
| `views/archisurance/3944.svg` | Application Structure View | as Archi (4.43% of its drawing differs) |
| `views/archisurance/3965.svg` | Organisation Tree View | deviates: parts of its slanted connections differ from Archi's by more than a pixel (8.10% of its drawing differs) |
| `views/archisurance/3999.svg` | Business Product View | as Archi (3.27% of its drawing differs) |
| `views/archisurance/4025.svg` | Service Realisation View | as Archi (5.60% of its drawing differs) |
| `views/archisurance/4056.svg` | Layered View | deviates: parts of its slanted connections, and the slanted edge at the lower right corner of its nodes, differ from Archi's (3.00% of its drawing differs) |
| `views/archisurance/4165.svg` | Actor Cooperation view | deviates: parts of its slanted and dashed connections differ from Archi's by more than a pixel (5.46% of its drawing differs) |
| `views/archisurance/4224.svg` | Business Cooperation View | deviates: parts of one slanted connection differ from Archi's by more than a pixel (4.60% of its drawing differs) |
| `views/archisurance/4279.svg` | Application Cooperation View | deviates: parts of its slanted connections differ from Archi's by more than a pixel (2.96% of its drawing differs) |
| `views/archisurance/4318.svg` | Implementation and Installation View | as Archi (7.38% of its drawing differs) |
