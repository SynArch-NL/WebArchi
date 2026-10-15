# Archi's images of the reference models

Frozen fixtures for the pixel comparison (`compare/archi-images.spec.ts`, `pnpm compare:archi`): the image that Archi 5.5 draws of every view of the two reference models, named `<view ID>.png`. Update these files only deliberately, in a reviewable commit, with the same Archi version, or record the new version here.

| Folder | Model | Views |
| --- | --- | --- |
| `archisurance/` | `packages/semantic-install/assets/generated/Archisurance.archimate`, the demo model of the stacks | 17 |
| `kitchen-sink/` | `packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate` | 15 |
| `fan-router/` | `packages/notation/test/fixtures/fan-router.archimate` | 2 |

## How they were made

With Archi 5.5.0 (build 202501291110) on Windows, through its command line, which writes an HTML report with an image of every view (`HTMLReportExporter`: `DiagramUtils.createModelReferencedImage(view, 1, 10)`, at scale 1 with a margin of 10):

```bash
"C:/Program Files/Archi/Archi.exe" -application com.archimatetool.commandline.app -consoleLog -nosplash --loadModel <model>.archimate --html.createReport <folder>
```

The images are the files `<folder>/<model ID>/images/<view ID>.png` of the report, copied unchanged (2026-10-10; the fan router's on 2026-10-15). The fan router's model is written for WebArchi's tests: straight connections between the same ends in several directions, at a junction, from a note, to a connection, beside one with a bendpoint, and to an object that lists its target connections in another order, with the same three connections in a view under Manhattan. Archi drew them with its default drawing preferences, as its workspace set none of them: curves and line jumps on connections, the ghosting of what a viewpoint does not allow, and Segoe UI 9 as the font of views. Their sizes are the area of each view with the margin at scale 1.

## What they do not show

- **Legends.** Archi 5.5 has none; they are in the source of a later version (`archi-master/`, 5.10), so a legend shows here as the note it is stored on.
- **Fonts on other systems.** The text is Windows' Segoe UI drawn by GDI. The comparison is meaningful on Windows with that font; elsewhere, text differs.
