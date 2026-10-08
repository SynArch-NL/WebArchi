# Kitchen sink model

The kitchen sink model of decision R: one model with everything that Archi stores. It covers:
- every concept type, and both figures of every element;
- specializations with images;
- every kind of diagram object and connection;
- junctions, relationships to relationships, connections to connections, and bendpoints;
- Manhattan routing and viewpoints;
- label expressions, legends, and the appearance features of Archi 5;
- a sketch view.

| File | What it is |
| --- | --- |
| `kitchen-sink.ts` | Builds the model and its images (made here as PNG files), with fixed, readable IDs |
| `write-kitchen-sink.ts` | Writes `kitchen-sink.archimate`: `node packages/archimate-io/test/fixtures/kitchen-sink/write-kitchen-sink.ts` |
| `kitchen-sink.archimate` | The model as WebArchi wrote it |
| `kitchen-sink.saved.archimate` | The frozen fixture: the same file after the user opened it in Archi 5.5 desktop, checked every view, and saved it with File > Save As (2026-10-08) |

Archi saved the model without any change: `model.xml` is the same apart from Archi's CRLF line ends, and the images are the same bytes. `test/kitchen-sink.test.ts` checks that, and that the builder still makes the same model.

Update the saved file only deliberately, in a reviewable commit, after the same check in Archi desktop.
