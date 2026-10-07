# Models saved by Archi 5.5

Frozen fixtures for the serialiser and the load pipeline of `packages/archimate-io`. Each `<name>.archimate` was written for WebArchi's tests; `<name>.saved.archimate` is what Archi made of it. Update these files only deliberately, in a reviewable commit.

| Input | What it covers |
| --- | --- |
| `edge-cases.archimate` | Escaping in attributes and text, non-ASCII characters, explicit defaults, empty strings, metadata, profiles, properties, features, nested folders, every kind of diagram object, connections with bendpoints, a sketch view; model version 4.9.0, so `Archimate32Handler` runs |
| `legacy-names.archimate` | `UsedByRelationship`, `DiagramModel`, the `relationship` attribute of connections, empty metadata, and the connection default `textPosition` (1 in Archi's Java code, 0 in the ecore) |
| `text-escaping.archimate` | `]]>` in an attribute and in text; a model without `xsi:type`, so without the xsi namespace |

## How the saved files were made

With Archi 5.5.0 (build 202501291110) on Windows, through its command line, which loads a model as Archi opens one (compatibility handlers, default folders) and saves it without the model checker:

```bash
"C:/Program Files/Archi/Archi.exe" -application com.archimatetool.commandline.app -consoleLog -nosplash --loadModel <name>.archimate --saveModel <name>.saved.archimate
```

Archi writes the line separator of its platform, CRLF on Windows; the saved files are stored with LF, as the repository stores all text. The default folders that Archi adds get random IDs (`id-` and 32 hexadecimal digits), which the tests leave out of the comparison.
