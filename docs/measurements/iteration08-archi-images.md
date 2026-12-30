# The pixel comparison with Archi, iteration 8

Every view of the reference models, as the workbench exports it as PNG at 100%, against the image that Archi drew of it: Archi 5.5 in the measurements up to iteration 13, and Archi 5.12.1 since then (#389). The acceptance of iteration 8 asks that the difference falls within an agreed tolerance for all views. This file keeps the measurement after each workset that changes the drawing.

## Setup

This is how the measurements up to iteration 13 were made. Since #388 the comparison runs without a stack and in the fonts of Archi's images, as the last section says; `docs/testing.md` ("Pixel comparison with Archi") has how it works now.

- **Archi's images:** `tests/gui/fixtures/archi-images/`, made with Archi's command line (`--html.createReport`), at scale 1 with a margin of 10; see its README. Every measurement up to iteration 13 is against the images of Archi 5.5.0, drawn on Windows; Archi 5.12.1 drew them again on 2026-12-29 (#389), at the end of this file.
- **Ours:** the export of workset 2, made by the workbench of the smoke stack in Chromium (`pnpm compare:archi` as it was then). Each view opens by its link, `#/models/<model>/views/<view>`.
- **The machine:** up to iteration 13 the development machine, Windows with Segoe UI, the font that Archi draws views with; on another system the text differs. The measurements for Archi 5.12.1 were made otherwise, as their sections say.
- **The measure:** the share of the drawing that differs.
  - Our image may be shifted by up to 4 pixels as a whole; the shift with the fewest differences counts.
  - A pixel differs when a pixel of either image has no pixel of the other at or next to it whose colour channels are each within 24. The neighbour forgives the anti-aliasing of edges and text, which Archi's renderer (GDI on Windows, cairo on Linux) and the browser do differently.
  - The share is of the drawn pixels, those that are not white in either image, so that the white around a view does not dilute it.
- **The report:** `test-results/archi-images/report.md`, with an image of the differences per view (`<view>.diff.png`, differences in red) and our export (`<view>.ours.png`).

## The tolerance

Since 2026-12-29 (#388), every view has a tolerance of its own, in `tests/gui/compare/tolerances.json`: what was measured, give or take 5 pixels. The last section says how that was chosen. Until then it was **10% of a view's drawing**, agreed with the user at the close of the iteration (2026-10-11): what matters is that WebArchi has Archi's functions, and a slight visual difference is no problem. The comparison failed every view above it, but for the sketch view, whose figures come with iteration 19.

## Measurements

### Baseline, workset 3 (2026-10-10)

Before the figures of this iteration: the drawing of iteration 7. What differs most:

- the figures of figure type 1 that are still placeholders (the element views of the kitchen sink);
- the fill colours of view references (Archimate View);
- the ghosting of what the viewpoint does not allow (the viewpoint view of the kitchen sink);
- connection labels, curves, and line jumps (Relationships, Connection appearance);
- the appearance features (Appearance);
- the position and line height of text, in every view.

The image sizes equal Archi's for all views but two: Appearance (ours 900 wide, Archi's 860) and Relationships (ours 940, Archi's 948).

Median 6.76%, largest 59.52%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 4.44% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.34% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.84% |
| archisurance | Business Process View (`3761`) | 0, 0 | 6.58% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 15.09% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 5.29% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 2.30% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 5.80% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 4.92% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 6.27% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.92% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 5.15% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 4.97% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 3.07% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 7.54% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 24.35% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 6.76% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 8.94% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 15.86% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.31% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 9.79% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 9.47% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 9.96% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 3.48% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 10.00% |
| kitchen-sink | Relationships (`id-view-relationships`) | -4, 0 | 20.30% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.94% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 6.54% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 11.34% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 59.52% |

### Workset 4, figure type 0 (2026-10-10)

Every element type draws its box and icon in figure type 0, among them the octagon of the motivation elements and the dashed grouping. The icons are small, so the shares move little; the images of the element views show them in place, as Archi draws them.

Median 6.72%, largest 59.52%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 3.10% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.34% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.84% |
| archisurance | Business Process View (`3761`) | 0, 0 | 6.49% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 15.09% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 5.29% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 2.22% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 5.80% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 4.92% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 6.27% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.92% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 5.15% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 4.92% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 3.07% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 7.20% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 24.32% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 6.72% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 8.81% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 15.71% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.31% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 9.72% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 9.11% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 9.27% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 3.45% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 9.91% |
| kitchen-sink | Relationships (`id-view-relationships`) | -4, 0 | 20.09% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.94% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 6.45% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 11.29% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 59.52% |

### Workset 5, figure type 1 of business to physical (2026-10-10)

The business, application, technology, and physical elements draw their own shapes in figure type 1. The element views of those layers drop from 6.7% to 11.3% to between 1.6% and 3.5%; side by side, the shapes equal Archi's.

Median 5.15%, largest 59.52%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 3.10% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.34% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.84% |
| archisurance | Business Process View (`3761`) | 0, 0 | 5.60% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 9.49% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 4.42% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 2.22% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.82% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 4.59% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 6.27% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.92% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 5.15% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 4.92% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 3.07% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 7.20% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 24.32% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 3.19% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 3.28% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 15.71% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.31% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 8.99% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 9.11% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 9.27% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 3.45% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.61% |
| kitchen-sink | Relationships (`id-view-relationships`) | -4, 0 | 20.09% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.94% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 6.45% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.51% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 59.52% |

### Workset 6, figure type 1 of strategy to grouping (2026-10-10)

Every element type now draws its own shape in figure type 1. The element views of the kitchen sink all differ by less than 3.6%, most of it text; the largest differences left are formatting, connections, view references, and the ghosting of the viewpoint view.

Median 4.42%, largest 59.52%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 3.10% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.34% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.84% |
| archisurance | Business Process View (`3761`) | 0, 0 | 5.60% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 9.49% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 4.42% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 2.22% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.82% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 3.80% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 6.27% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.92% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 5.15% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 4.92% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 3.07% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 7.20% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 24.32% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 3.19% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 3.28% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 15.71% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.31% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.86% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 9.11% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.96% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.78% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.61% |
| kitchen-sink | Relationships (`id-view-relationships`) | -4, 0 | 20.09% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.94% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.48% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.51% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 59.52% |

### Workset 7, formatting and ghosting (2026-10-10)

Gradients, the ghosting of what the viewpoint does not allow, and Archi's line metrics of Segoe UI at 9 points (an ascent of 12 and lines of 15 pixels). The viewpoint view went from 59.5% to 13.4%; text moved to Archi's lines in every view, which took most views down by 0.3 to 1 point.

Median 3.84%, largest 21.35%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 2.58% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.10% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.43% |
| archisurance | Business Process View (`3761`) | 0, 0 | 4.97% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 8.42% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 3.84% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 1.93% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.13% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 2.90% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 5.07% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.51% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 4.80% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 3.97% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 2.57% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 6.33% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 20.09% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 2.67% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 2.74% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 14.43% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.28% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.62% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 8.12% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.77% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.70% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.44% |
| kitchen-sink | Relationships (`id-view-relationships`) | -4, 0 | 19.61% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.86% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.30% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.01% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 13.43% |

### Workset 8, connections (2026-10-10)

Curves at bendpoints, jumps over crossing connections, labels with the line left out under them, and the line styles and arrows of plain connections. The Relationships view went from 19.6% to 7.7%; labels sit where Archi puts them. What differs in text-heavy views is mostly where a label wraps, as the browser measures text a little differently from Windows.

Median 3.84%, largest 21.35%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 2.58% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.10% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.76% |
| archisurance | Business Process View (`3761`) | 0, 0 | 4.88% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 8.42% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 3.84% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 1.93% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.13% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 2.90% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 5.07% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.51% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 4.74% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 3.95% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 2.57% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 6.33% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 19.80% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 2.67% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 2.74% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 14.78% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.28% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.62% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 8.12% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.77% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.70% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.44% |
| kitchen-sink | Relationships (`id-view-relationships`) | 2, 0 | 7.74% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.63% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.30% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.01% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 13.43% |

### Workset 9, Manhattan routing (2026-10-10)

Manhattan routes for views with that router. The Manhattan view of the kitchen sink went from 9.1% to 5.7%; its routes take the same turns as Archi's, with one middle row 2 pixels lower.

Median 3.84%, largest 21.35%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 2.58% |
| archisurance | Archimate View (`3641`) | 0, 0 | 21.35% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.10% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.76% |
| archisurance | Business Process View (`3761`) | 0, 0 | 4.88% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 8.42% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 3.84% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 1.93% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.13% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 2.90% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 5.07% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.51% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 4.74% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 3.95% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 2.57% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 6.33% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 19.80% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 2.67% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 2.74% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 14.78% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.28% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.62% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 5.69% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.77% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.70% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.44% |
| kitchen-sink | Relationships (`id-view-relationships`) | 2, 0 | 7.74% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.63% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.30% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.01% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 13.43% |

### Workset 10, images and view references (2026-10-10)

Images of objects, specializations, and image objects, and view references with the name and icon of their view. The Archimate View of Archisurance, twelve view references, went from 21.35% to 1.95%; the Appearance view of the kitchen sink from 19.80% to 6.27%, where its label expressions (workset 11) differ most; the Viewpoint view, with the images of two specializations, from 13.43% to 3.63%. Enlarged beside Archi's, the images, the view reference's icon, and the image object sit on the same pixels.

Median 3.63%, largest 12.63%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 2.58% |
| archisurance | Archimate View (`3641`) | 0, 0 | 1.95% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.10% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.76% |
| archisurance | Business Process View (`3761`) | 0, 0 | 4.88% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 8.42% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 3.84% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 1.93% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.13% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 2.90% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 5.07% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.51% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 4.74% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 3.95% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 2.57% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 6.33% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 6.27% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 2.67% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 2.74% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 9.16% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.28% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.62% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 5.69% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.77% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.70% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.44% |
| kitchen-sink | Relationships (`id-view-relationships`) | 2, 0 | 7.74% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.63% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.30% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.01% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 3.63% |

### Workset 11, label expressions in views (2026-10-11)

The components with a label expression show its rendered text. Enlarged beside Archi's, the three labels of the Appearance view (a name, type, and property on three lines; a name and specialization) sit on the same pixels; that view went from 6.27% to 6.20%. The Connection appearance view went from 9.16% to 9.47%: its connection label is now Archi's longer text, which Archi draws in Arial 9 italic about 6 pixels wider than the browser over 32 characters, the known difference of text metrics.

Median 3.63%, largest 12.63%.

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 2.58% |
| archisurance | Archimate View (`3641`) | 0, 0 | 1.95% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.10% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.76% |
| archisurance | Business Process View (`3761`) | 0, 0 | 4.88% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 8.42% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 3.84% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 1.93% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.13% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 2.90% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 5.07% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.51% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 4.74% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 3.95% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 2.57% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 6.33% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 6.20% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 2.67% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 2.74% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 9.47% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.28% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.62% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 5.69% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.77% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.70% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.44% |
| kitchen-sink | Relationships (`id-view-relationships`) | 2, 0 | 7.74% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.63% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.30% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.01% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 3.63% |

### Iteration 12, workset 9, the fan router (2026-10-15)

Straight connections between the same ends now fan out as draw2d's FanRouter spreads them. A third reference model, the fan router's (`packages/notation/test/fixtures/fan-router.archimate`), was drawn by the same Archi 5.5 and added to the comparison with its two views. Enlarged beside Archi's, every fan bends at the same pixels. The 32 views of the two reference models are unchanged to the hundredth, since none of them has two straight connections between the same ends.

Median 3.32%, largest 12.63% (the sketch view, outside the tolerance).

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| fan-router | Fans (`id-view-fans`) | 0, 0 | 4.70% |
| fan-router | Fans under Manhattan (`id-view-fans-manhattan`) | 0, 0 | 1.58% |

### Iteration 13, workset 11, formatting (2026-10-15)

Iteration 13 makes the formats editable, draws legends, and places a connection's label at an end as Archi does. A fourth reference model, the formatting model (`packages/notation/test/fixtures/formatting/formatting.archimate`), is formatted through WebArchi's own operations (`pnpm make:formatting-model`: the setFormat and setLabelExpression that the properties panel sends) and drawn by the same Archi 5.5; its four views joined the comparison. The first comparison showed two differences in its Connections view: a label at the source or target of a connection sat on the other side of the line (fixed in workset 11, `placeConnectionLabel`), and a label offset (`textRelativePosition`), which Archi 5.5 does not have yet and draws in the middle; the model leaves the offset out, which the unit tests check against the source of Archi 5.10.

The Appearance view of the kitchen sink went from 6.20% to 8.66%: its legend, which Archi 5.5 draws as an empty note, is now drawn with its entries. The other 33 views of the earlier models are unchanged to the hundredth.

Median 3.80%, largest 12.63% (the sketch view, outside the tolerance).

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| --- | --- | --- | --- |
| archisurance | Goal and Principle View (`16fe3cf9`) | 0, 0 | 2.58% |
| archisurance | Archimate View (`3641`) | 0, 0 | 1.95% |
| archisurance | Organisation Structure View (`3698`) | 0, 0 | 2.10% |
| archisurance | Business Function View (`3722`) | 0, 0 | 3.76% |
| archisurance | Business Process View (`3761`) | 0, 0 | 4.88% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 8.42% |
| archisurance | Application Behaviour View (`3865`) | 0, 0 | 3.84% |
| archisurance | Technical Infrastructure View (`3893`) | 0, 0 | 1.93% |
| archisurance | Application Structure View (`3944`) | 0, 0 | 4.13% |
| archisurance | Organisation Tree View (`3965`) | 0, 0 | 9.06% |
| archisurance | Business Product View (`3999`) | 0, 0 | 2.90% |
| archisurance | Service Realisation View (`4025`) | 0, 0 | 5.07% |
| archisurance | Layered View (`4056`) | 0, 0 | 2.51% |
| archisurance | Actor Cooperation view (`4165`) | 0, 0 | 4.74% |
| archisurance | Business Cooperation View (`4224`) | 0, 0 | 3.95% |
| archisurance | Application Cooperation View (`4279`) | 0, 0 | 2.57% |
| archisurance | Implementation and Installation View (`4318`) | 0, 0 | 6.33% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 8.66% |
| kitchen-sink | Elements: application (`id-view-application`) | 0, 0 | 2.67% |
| kitchen-sink | Elements: business (`id-view-business`) | 0, 0 | 2.74% |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 9.47% |
| kitchen-sink | Elements: connector (`id-view-connector`) | 0, 0 | 0.28% |
| kitchen-sink | Elements: implementationMigration (`id-view-implementation-migration`) | 0, 0 | 1.62% |
| kitchen-sink | Manhattan routing (`id-view-manhattan`) | 0, 0 | 5.69% |
| kitchen-sink | Elements: motivation (`id-view-motivation`) | 0, 0 | 1.77% |
| kitchen-sink | Elements: other (`id-view-other`) | 0, 0 | 0.70% |
| kitchen-sink | Elements: physical (`id-view-physical`) | 0, 0 | 1.44% |
| kitchen-sink | Relationships (`id-view-relationships`) | 2, 0 | 7.74% |
| kitchen-sink | Sketch (`id-view-sketch`) | 0, 0 | 12.63% |
| kitchen-sink | Elements: strategy (`id-view-strategy`) | 0, 0 | 1.30% |
| kitchen-sink | Elements: technology (`id-view-technology`) | 0, 0 | 3.01% |
| kitchen-sink | Viewpoint: Application Cooperation (`id-view-viewpoint`) | 0, 0 | 3.63% |
| fan-router | Fans under Manhattan (`id-view-fans-manhattan`) | 0, 0 | 1.58% |
| fan-router | Fans (`id-view-fans`) | 0, 0 | 4.70% |
| formatting | Connections (`id-view-connections`) | 0, 0 | 7.97% |
| formatting | Figures (`id-view-figures`) | 0, 0 | 6.09% |
| formatting | Labels (`id-view-labels`) | 0, 0 | 5.20% |
| formatting | Objects (`id-view-objects`) | 0, 0 | 4.36% |

### The images of Archi 5.12.1 (2026-12-29, issue #389)

The reference images are drawn again by the release of Archi that the pinned source is, 5.12.1, on Linux, with Selawik in place of Segoe UI. What the notation draws is now compared with what the same source draws.

This was not a run of `pnpm compare:archi`. Headless Chromium drew every view from its scene, outside the workbench and without a stack, with the same Selawik under the name Segoe UI, and the function of the comparison counted the differences. So the shares are an indication, and the tolerance of 10% stays as it was agreed; which tolerance holds with the new images, and where the comparison runs, is #388.

Median 3.47%, largest 12.35% (the sketch view, outside the tolerance); all others are below 10%, and no image is shifted. The five largest after the sketch view:

| Model | View | Shift | Differing share |
| --- | --- | --- | ---: |
| kitchen-sink | Connection appearance (`id-view-connections`) | 0, 0 | 9.03% |
| kitchen-sink | Appearance (`id-view-appearance`) | 0, 0 | 8.27% |
| archisurance | Information Structure View (`3821`) | 0, 0 | 7.89% |
| kitchen-sink | Relationships (`id-view-relationships`) | 0, 0 | 7.30% |
| formatting | Connections (`id-view-connections`) | 0, 0 | 7.25% |

- **What the images of Archi 5.5 could not settle:** the legend of the Appearance view is drawn by Archi too, with the same entries at the same places; and the realization of the Relationships view whose bendpoint lies inside its source starts at the source's corner, as WebArchi draws it.
- **What is left** is mostly text: the browser sets the same font a little wider than Archi, so that some labels break into other lines. Beside it, these differ in the views with formats and relationships:
  - The arrow head of a wide connection is outlined at the width of the connection here, and at one pixel by Archi (#390).
  - A line of two pixels lies half a pixel lower here (#390).
  - The fill of a figure lies half a pixel off here, which shows where the line is translucent or dashed (#390). At a line width of 3 this came with the new release, which fills on whole pixels since it rounds the offset of the line down; at a width of 1, both releases do.
  - The Connections view of the formatting model is 595 pixels high here and 596 in Archi's image, not explained yet (#390).
  - The strength of an influence, which Archi adds to its label, is missing here (#654).

### A tolerance per view, in CI (2026-12-29, issue #388)

The first run of the comparison that CI runs, on the drawing of `574edd4d` with Archi's images of #389. Nothing in the drawing of a view changed with it. The shares are lower than those above, as the comparison no longer measures what is not WebArchi's:

- **The same fonts, drawn the same way.** The browser has the font files that Archi's images were drawn with, and smooths letters in grey, as Archi does there. Before, it drew them on a coloured fringe and set some a little wider, so that labels broke otherwise.
- **The PNG export itself** is what is compared, as before #389, and not a picture of a page.
- **No shift.** The measure tried our image up to 4 pixels away from its place, and took the best. Every view fits best at its own place, and a drawing that lies a few pixels off is a fault that the comparison should show.

Median 0.70%, largest 11.26% (the sketch view, whose figures are not drawn yet), and 2.25% but for that one. The tolerance of a view is its number of pixels, give or take 5.

| View | Name | Differing pixels | Share |
| --- | --- | ---: | ---: |
| `archisurance/16fe3cf9` | Goal and Principle View | 1495 | 0.67% |
| `archisurance/3641` | Archimate View | 1660 | 0.46% |
| `archisurance/3698` | Organisation Structure View | 1472 | 0.67% |
| `archisurance/3722` | Business Function View | 1522 | 0.61% |
| `archisurance/3761` | Business Process View | 2969 | 1.48% |
| `archisurance/3821` | Information Structure View | 2349 | 2.25% |
| `archisurance/3865` | Application Behaviour View | 1263 | 0.91% |
| `archisurance/3893` | Technical Infrastructure View | 1365 | 0.55% |
| `archisurance/3944` | Application Structure View | 1232 | 1.05% |
| `archisurance/3965` | Organisation Tree View | 717 | 1.17% |
| `archisurance/3999` | Business Product View | 623 | 0.43% |
| `archisurance/4025` | Service Realisation View | 1299 | 1.27% |
| `archisurance/4056` | Layered View | 5038 | 0.73% |
| `archisurance/4165` | Actor Cooperation view | 2985 | 1.19% |
| `archisurance/4224` | Business Cooperation View | 2297 | 1.18% |
| `archisurance/4279` | Application Cooperation View | 876 | 0.38% |
| `archisurance/4318` | Implementation and Installation View | 753 | 1.28% |
| `kitchen-sink/id-view-appearance` | Appearance | 4578 | 2.20% |
| `kitchen-sink/id-view-application` | Elements: application | 1374 | 0.34% |
| `kitchen-sink/id-view-business` | Elements: business | 1509 | 0.38% |
| `kitchen-sink/id-view-connections` | Connection appearance | 347 | 0.87% |
| `kitchen-sink/id-view-connector` | Elements: connector | 24 | 0.02% |
| `kitchen-sink/id-view-implementation-migration` | Elements: implementationMigration | 876 | 0.37% |
| `kitchen-sink/id-view-manhattan` | Manhattan routing | 206 | 0.62% |
| `kitchen-sink/id-view-motivation` | Elements: motivation | 753 | 0.19% |
| `kitchen-sink/id-view-other` | Elements: other | 71 | 0.03% |
| `kitchen-sink/id-view-physical` | Elements: physical | 315 | 0.13% |
| `kitchen-sink/id-view-relationships` | Relationships | 2081 | 1.71% |
| `kitchen-sink/id-view-sketch` | Sketch | 9343 | 11.26% |
| `kitchen-sink/id-view-strategy` | Elements: strategy | 913 | 0.38% |
| `kitchen-sink/id-view-technology` | Elements: technology | 2200 | 0.55% |
| `kitchen-sink/id-view-viewpoint` | Viewpoint: Application Cooperation | 159 | 0.44% |
| `fan-router/id-view-fans-manhattan` | Fans under Manhattan | 83 | 0.61% |
| `fan-router/id-view-fans` | Fans | 812 | 0.94% |
| `formatting/id-view-connections` | Connections | 1290 | 2.18% |
| `formatting/id-view-figures` | Figures | 135 | 0.78% |
| `formatting/id-view-labels` | Labels | 672 | 1.12% |
| `formatting/id-view-objects` | Objects | 1807 | 1.07% |

The one text in Arial italic, on a connection of the view Connection appearance, was drawn as the regular letters slanted at first, as its italic face was not among the browser's fonts. That view then had 702 differing pixels, 1.76%.

**How the margin was chosen.** The same machine gives the same bytes every time: over repeated runs, with and without the processor's graphics paths, and in the full Chromium as well as the headless one, none of the 38 images differed. So the margin is not for the noise between runs; there is none. It is for another processor or browser that rounds a colour one step otherwise, which was imitated:

| Rounded one step otherwise | Largest change of a count | Changes over 5 |
| --- | ---: | ---: |
| 1% of the pixels | 7 | 3 of 152 |
| 5% of the pixels | 29 | 66 of 152 |
| Every pixel | about 300 | not counted |

A margin that covers the last two rows would let through what the comparison is for: at 10 pixels, 3 missing connections and 191 wrong arrow heads pass, at 5 none and 54. So the margin is 5, and a new browser that draws otherwise asks for a new measurement.

**What fails, and what still passes.** Each object of the 38 views was changed in the scene, one at a time, and its view compared:

| Change | Tried | Fails | Passes |
| --- | ---: | ---: | ---: |
| An element that is missing | 506 | 505 | 1 |
| A label that is missing | 497 | 492 | 5 |
| A label 1 pixel to the right | 497 | 418 | 79 |
| A label 1 pixel lower | 497 | 281 | 216 |
| A label 2 pixels to the right | 497 | 476 | 21 |
| A label 2 pixels lower | 497 | 487 | 10 |
| A label 3 pixels to the right | 497 | 483 | 14 |
| A label 3 pixels lower | 497 | 489 | 8 |
| A label 5 pixels to the right | 497 | 489 | 8 |
| A label 5 pixels lower | 497 | 489 | 8 |
| An element 1 pixel to the right | 506 | 453 | 53 |
| An element 2 pixels to the right | 506 | 502 | 4 |
| A connection that is missing | 270 | 270 | 0 |
| An arrow head that is missing | 242 | 224 | 18 |
| An arrow head of another relationship | 1022 | 986 | 36 |
| A dashed line that is solid, or a solid one dashed | 270 | 251 | 19 |
| The label of a connection that is missing | 67 | 64 | 3 |

**Faults in the drawing code itself**, one at a time, with `pnpm compare:archi` each time:

| Fault | Views that fail |
| --- | ---: |
| The last object of every view is not drawn | 38 |
| The last connection of every view is not drawn | 24 |
| Serving has the filled arrow head of triggering | 10 |
| Composition has the hollow diamond of aggregation | 3 |
| Assignment without its ball | 8 |
| The hollow triangle 1 pixel shorter | 4 |
| The open arrow head 1 pixel longer | 13 |
| Flow with a solid line | 5 |
| Every label of an object 2 pixels to the right | 38 |
| Every label of an object 1 pixel lower | 36 |
| Every label of a connection 2 pixels lower | 10 |
| Labels not clipped to their boxes | 4 |
| Ghosted labels without their white copy | 1 |
| Letters not fitted to the pixels (`fonts.conf`) | 38 |

Without Selawik in the place of Segoe UI, or without `fonts.conf`, the comparison ends at the first such text, with the font that the browser took.

**What passes, and why:**

- **What shows nothing** passes: the missing element is a junction of which its view shows nothing, the five labels are of small interfaces in the Actor Cooperation view that have no room for them, and in the two views of the fan router some connections lie under others, with their arrow heads and labels.
- **Small arrow heads and dashes** pass where they differ in a few pixels only, as at a junction or on a line of a few dashes.
- **One pixel** is mostly forgiven for a label, as the measure accepts a like pixel next to its place. So a shift of a whole view by one pixel is held by its lines and figures and not by its text.
- **Differences that the images have already** are within the tolerance: those of #390 and #391, and the sketch view. A second fault in the same pixels does not count twice. What #655 is about, the pictures of the figures in the touch shell, is in no view, so no tolerance holds it.

### The strength of an influence (2026-12-30, issue #654)

The label of an influence shows its strength as in Archi. One view of the reference models has an influence with a strength, `++` without a name: `kitchen-sink/id-view-relationships`, which went from 2,081 differing pixels to 2,071, 1.71% both times. The other 37 views did not change.

Archi's label is a space and the strength there, and Archi draws the space, so that `++` lies 3 pixels right of where the label begins. An SVG text drops the spaces that it begins with. Drawn so, the view had 2,089 differing pixels, more than without the strength. With the text begun behind the space, no pixel of the label differs.
