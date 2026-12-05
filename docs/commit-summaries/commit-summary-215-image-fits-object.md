# Commit summary: an image larger than its object is scaled down to fit in it (#215)

## Scope

A change of #215, on the branch `feat/215-image-fits-object` from `main` at `bc95561`, at the user's request of 2026-11-25. An element can show an image: its own, or its specialization's. An image larger than the element's figure showed only a part of itself, as the figure clips it, so a specialization's picture of a larger size was hardly recognisable on the element.

## Changes

- **An image in one of the nine positions** (top left to bottom right) is drawn at its natural size when it fits. When it is larger than the room it has, it is scaled down to fit in it, with its aspect ratio (`packages/notation/src/figure-parts.ts`, `fittedImageSize` and `imageRoom` in `imageShapes`).
  - The room is the figure's image area less the offsets that push the image inwards, within the bounds that clip it. So the image of a node lies below the box's top face, and a group's below its tab.
  - The side that limits the image takes the room's size exactly, and the other its proportion, rounded.
  - A room without size gives no size.
- **The fill position keeps Archi's cover.**
- **The model's data does not change:** the `.archimate` file keeps the image and its position.
- **Where it holds:** both shells, the exports of a view, the previews of figures, and the thumbnails of templates all draw a figure through `imageShapes`. A legend's icons (`legend.ts`) and an image object (`DiagramImageFigure`) size their images their own way, as before.
- **Documents:**
  - `docs/adr/README.md`: the decision, in the table of other decisions;
  - `docs/testing.md`: the new GUI flow.

## Deviation from Archi

Archi draws an image in the nine positions at its natural size and clips it to the figure (`IconicDelegate.drawIcon` without a maximum size). WebArchi scales an image that does not fit down into its room, at the user's request of 2026-11-25, so that a large picture shows whole. Images that fit, and the fill position, are drawn as Archi draws them.

## Archi sources

`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/figures/IconicDelegate.java` (`drawIcon`), whose port in `imageShapes` gains the scaling.

## The agent's review before the pull request

The agent's own review at high effort ran on the change before it was committed. Each finding was first refuted where possible:

1. **The image was fitted to the clip bounds but placed in its area with the offsets.** So it was cut off where the area is smaller, as in a node, or an offset pushes it in, as below a group's tab or in an octagon. **Fixed:** it fits in the room that its position leaves (`imageRoom`).
2. **Rounding down left the limiting side a pixel short.** **Fixed:** it takes the room's size exactly.
3. **Tests covered only an area equal to its clip.** **Fixed:** tests of a node's room and a tab's offset.
4. **The GUI flow allowed a pixel's difference.** **Fixed:** it checks the picture square and whole within its bounds.
5. **The decision row linked a commit summary that did not exist yet.** **Fixed:** this is it.
6. **A room without size gave the image its natural size.** **Fixed:** it gives no size.
7. **A second rule of scaling beside `scaledSize` of `@webarchi/core`.** **Kept:** `scaledSize` is Archi's `ImageFactory.getScaledSize`, which fits in one square size for the legend's icons, as Archi does. This fits in a room of its own width and height, which Archi has no rule for.
8. **The decision row stood among rows of October.** **Fixed:** it is the last row.

## Validation

- **`pnpm check`** passed: 3151 unit tests, with 1 skipped, and the performance tests. `packages/notation/test/images.test.ts` gains three tests:
  - an image larger than its area is scaled down in its position;
  - it fits in the room of a node and below a tab, its limiting side takes the room's size exactly, and a room without size gives none;
  - an image that fits keeps its size, and the fill position its cover.
- **The smoke stack**, with HealthyData at `origin/main` `0532da9`:
  - the new `image-fit.spec.ts` passed: a picture of 1024 by 1024 pixels as a specialization's image, given to Client, shows whole and square within its bounds;
  - the full GUI suite: 201 passed and 5 skipped. Its golden images are unchanged.
- **The comparison with Archi's drawings** (`pnpm compare:archi`): 36 passed and 2 failed, the kitchen sink's Appearance (10.13%) and Connection appearance (11.05%), each above the tolerance of 10%.
  - The run on `main` gives the same shares, to the last digit, so this change leaves those views as they were: their images fit in their objects.
  - The two views were recorded last at 8.66% and 9.47% (2026-10-15). They are a drift of their own, reported to the user apart from this issue.
- **No integration smoke run:** the change is in the drawing of the web, without a contract.

## Limitations and follow-up

- A legend's icons keep Archi's scaling to one square size.
