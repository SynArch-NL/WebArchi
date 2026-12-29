# Archi's images of the reference models

Frozen fixtures for the pixel comparison (`tests/gui/compare/`, `pnpm compare:archi`): the image that Archi 5.12.1 draws of every view of the reference models, named `<view ID>.png`.

They are of the release that the pinned source is (`archi-master/`, [ADR-0001](../../../../docs/adr/0001-archi-source-as-submodule.md)), so that a drawing that follows the source is compared with what that source draws. A newer release is taken up by an issue of its own, the source and the images together. Update these files only deliberately, in a reviewable commit, and look at every image that changes.

`drawn-from.json` says what they were drawn from: the release, and a SHA-256 of every model, of every file of the recipe, of the fonts (Selawik and Liberation), and of every image. The command below writes it; never change it by hand. `scripts/lib/archi-images.test.mjs` fails in `pnpm check` when it does not match:

- a model, the recipe, or a font is not the one that the images were drawn from;
- an image is not the one that was drawn, a view has no image, or an image has no view;
- the release that drew them, the one named here, and the one of the pinned source are not the same.

| Folder | Model | Views |
| --- | --- | --- |
| `archisurance/` | `packages/semantic-install/assets/generated/Archisurance.archimate`, the demo model of the stacks | 17 |
| `kitchen-sink/` | `packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate` | 15 |
| `fan-router/` | `packages/notation/test/fixtures/fan-router.archimate` | 2 |
| `formatting/` | `packages/notation/test/fixtures/formatting/formatting.archimate` | 4 |

## How they are made

```bash
pnpm make:archi-images
```

The command (`scripts/make-archi-images.mjs`) builds `scripts/archi-images/Dockerfile` and, when every view has its image, replaces all four folders by what comes out. It needs Docker with BuildKit and the network, no display, and no installation of Archi. In the build:

- **Archi** is its Linux build of the release, from Archi's own downloads, held to the SHA-256 that Archi publishes for it.
- **The command line** of Archi loads a model and writes an HTML report with an image of every view, at scale 1 with a margin of 10 (`HTMLReportExporter`, `DiagramImageFactory`). The images are the files `<model ID>/images/<view ID>.png` of the report, unchanged. Archi draws them with its default drawing preferences: curves and line jumps on connections, and the ghosting of what a viewpoint does not allow.
- **The font of a view** is set to Segoe UI 9, which is Archi's default on Windows. On Linux it is the system's sans-serif font.
- **[Selawik](https://github.com/microsoft/Selawik)** stands in for Segoe UI, which may not be distributed: Microsoft's open font (OFL-1.1) whose letters are as wide as Segoe UI's. Its files are in `tests/gui/fixtures/fonts/selawik/`, release 1.01. Liberation stands in the same way for Arial and Times New Roman, which some objects of the models name. The build takes it from Ubuntu's package `fonts-liberation`; the four faces that the models use are also in `tests/gui/fixtures/fonts/liberation/`, unchanged from the same package, for the browser that draws WebArchi's side. The build gives the faces that it drew in beside the images, and the command replaces these files by them, so a newer package brings its Liberation to both sides. `docs/testing.md` ("Pixel comparison with Archi") says what a face that the models use anew needs.

Drawing them twice gave the same bytes. The packages of Ubuntu are not pinned, so a later build may draw a letter or an edge a little otherwise; the command names every image that changed. How far WebArchi's drawing may be from each image is measured against these files, so measure it again after drawing them (`pnpm measure:archi`). These were drawn on 2026-12-29 with cairo 1.18.0, Pango 1.52.1, GTK 3.24.41, and Liberation 2.1.5.

## The models

The fan router's model is written for WebArchi's tests: straight connections between the same ends in several directions, at a junction, from a note, to a connection, beside one with a bendpoint, and to an object that lists its target connections in another order, with the same three connections in a view under Manhattan.

The formatting model is made by WebArchi, not by hand: `pnpm make:formatting-model` (`tests/integration/make-formatting-model.mjs`) imports its unformatted base (`formatting-base.archimate` in the same folder) into the smoke stack, formats its four views through the operations that the properties panel sends (fill colours, gradients, opacities, line colours, widths, and styles, icon colours and visibility, fonts and their colours, text alignment and position, border types, figures, connection label positions, the lines and arrows of plain connections, a junction's hidden arrowheads, and label expressions), exports it, and deletes it again.

## What they do not show

- **Windows' own letters.** Archi's users on Windows see Segoe UI drawn by Windows. Here the letters are Selawik's, drawn by Pango and cairo, so a label is as wide as there but not the same to the pixel.
- **A legend with a relationship.** The one legend of the models, in the kitchen sink's Appearance view, lists elements only.
- **A label offset** (`textRelativePosition`). The one connection with an offset, in the kitchen sink's Connection appearance view, has its label at its source, where Archi leaves the offset out.
