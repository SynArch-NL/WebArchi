# 0007. The RDF mapping of models

- Status: Accepted
- Date: 2026-10-08
- Builds on: [ADR-0005](0005-rdf-namespaces.md) (namespaces) and [ADR-0006](0006-metamodel-in-rdf.md) (the metamodel in RDF); the measurements of iteration 4 decide A, B, and E on top of it

## Context

Iteration 3 delivered the in-memory model of an Archi model (`packages/core`) and reads and writes it as `.archimate` without loss (`packages/archimate-io`). Iteration 4 stores that model in OneDB and reads it back, within HealthyData's storage contract:

- no blank nodes, language tags, or named graphs;
- a fixed set of literal datatypes, including `xsd:int`, `xsd:boolean`, `xsd:string`, `xsd:dateTime`, and `xsd:hexBinary`;
- SHACL Core over the whole graph on every write, within 30 seconds;
- 250,000 stored triples for the whole dataset, of which the semantic assets take about 16,000 (about 17,000 with the vocabulary and shapes of this ADR);
- request bodies of 8 MiB by default (up to 64 MiB), and no transaction across requests.

The development agreements fix identity (§6: IRIs with model scope, the Archi ID as a literal) and order (§3: explicit). Decision K was taken for this iteration: images are stored in OneDB as `xsd:hexBinary`.

The IRIs and predicates end up in every stored triple, so their naming is effectively permanent.

## Decision

**One mapping, generated where possible.** The mapping is driven by `METAMODEL_CLASSES`, as the parser and the serialiser are. The table of classes, predicates, datatypes, and the few renames below is generated into `packages/core`; the vocabulary and shapes (workset 3) and the package `packages/model-rdf` (workset 4) use it. No hand-written list of features exists next to it.

**Identity.**

| Resource | IRI |
| --- | --- |
| Model | `<SEMANTIC_BASE_IRI>model/<modelId>`; `modelId` is a new random ID per import, so the same file imported twice gives two models. It is the model's `id` in the app-api. The demo model of the installation has the fixed ID `demo-archisurance` |
| Folder, concept, profile, view, diagram component (object or connection) | `<model IRI>/<kind>/<archiId>`, with the kinds `folder`, `concept`, `profile`, `view`, and `component`; the Archi ID is percent-encoded (everything but unreserved characters) |
| Objects without an Archi ID | `<owner IRI>/<list>/<index>`: `property`, `feature`, `bendpoint`, and `entry` (metadata); `<model IRI>/metadata` for the metadata |
| Image | `<model IRI>/image/<percent-encoded image path>` |

Every resource has `mdl:model` (except the model) and, when it has an Archi ID, `mdl:archiId` with the ID as stored. The app-api translates between IRIs and route IDs in one identity helper only.

**Which IDs an object may have** (issue #326, 2026-12-04). An Archi ID is any text to Archi: its model declares the ID an EMF ID attribute (`IIdentifier`), its checker asks only that one is set (`ModelChecker.checkHasIdentifier`), and it reads whatever a file holds. Archi itself makes `id-` and a UUID without dashes (`UUIDFactory.createID`; eight hexadecimal digits before version 4), takes the identifiers of an exchange file, which are XML names (`XMLModelImporter`), and takes from a CSV file only letters, digits, and `._-` (`CSVImporter.checkIDForInvalidCharacters`). WebArchi carries every ID as it is, percent-encoded in the IRI and in an address, except four kinds, which are refused where an ID comes in (`archiIdProblem` of `packages/core`; the model checker reports them as `InvalidIdentifier`):

- **white space** in it, as before: a file writes references as IDs separated by white space;
- **half of a surrogate pair**, which is no character: no file and no IRI can hold it. The IRI helper answers for such a text all the same, with bytes that the encoding of no character gives, so that a request that names one finds nothing, like any unknown ID, where `encodeURIComponent` threw;
- **`.` and `..`**: an address reads them as steps in its path, also percent-encoded, so no route with the ID in its path can name the object. They were stored and round-tripped, and the details of such an object could not be read by its address; an operation names an object in its body, and renamed and deleted such an object like any other;
- **more than 200 characters** (code points), the length that every contract of the app-api takes for an ID. Such an object was stored, and every route refused its ID. The router counts an ID in a path in UTF-16 code units and took 100 by default, so that an ID of 101 to 200 characters was refused there too; it takes 400 now, twice the 200.

The first two no file of Archi can hold in a way that Archi reads back. The last two Archi accepts, and makes in none of its own ways: an ID of `.` or `..` comes from a file written by hand, or from a CSV file made so, and no importer of Archi makes an ID longer than its source's.

1. **Refuse or carry `.` and `..`.** **Chosen:** refuse. **Not chosen:** carry them under another spelling in the address: every route with an ID in its path, the generated client, and every other client would have to know that spelling, for IDs that no tool writes. **Not chosen:** give the object a new ID at the import: the model would no longer round-trip, and what refers to the object from outside the file would point nowhere, without a word.
2. **Refuse or carry more than 200 characters.** **Chosen:** refuse, at the length that the contracts already state. **Not chosen:** a longer limit: an ID is percent-encoded into the IRI of its object and of everything that the object owns, up to twelve characters for one, so the limit bounds the IRIs that HealthyData indexes; every contract would change for IDs that no tool writes.
3. **Where the rule is asked.** **Chosen:** where an ID comes in. In the model checker, which every way in of a whole model runs (the import of a model file, of an exchange file, of a template, of another model or CSV files into a model, and a model from a template), so the refusal is `400` `ModelCheckFailed` with the problem `InvalidIdentifier`; in the mapping of a whole model, as `InvalidValue`, for a caller that skipped the checker; and in the operations, once, on the `mdl:archiId` that an operation adds, as `400` `InvalidObject` (`InvalidText` for half a surrogate pair, as for every text). **Not chosen:** a pattern in the contracts of the routes: an ID in a request mostly names an object that is stored, which is found or not, and an object stored before this rule keeps its ID through an edit.
4. **What is stored already, and what an inverse puts back.** The import took `.`, `..`, and a long ID until this rule, and the operations took `.`, `..`, and white space, so an installation can hold such objects. **Chosen:** the two rules that only an address asks (`.` and `..`; more than 200 characters) are asked of what comes in, not of what is stored, so that nothing stored gets stuck:
   - a stored model is written to a file with them (the export of a model and of a template; `writeArchimateFile` does not ask them), as a file holds such an ID and Archi opens it;
   - an import into a stored model asks them of the objects that the import brings in, not of those that the model held already;
   - an inverse puts back what was stored ([ADR-0014](0014-operations-api.md)): a `restore`, an operation that says it restores (`restore: true`), and `replaceModel`, the inverse of an import, are not asked them, so a delete of such an object and an import into its model can be undone. A `restore` is not asked about white space either, as before the rule. The app-api keeps no record of what was deleted and cannot tell an inverse from a restore that a client wrote, so a client with the role of an editor can still store such an ID in its own model that way, as it could before.

   White space and half of a surrogate pair, which no file holds, stay refused wherever they were: at the export and at an import into the model (`500` `StoredModelInvalid` and `400` `ModelCheckFailed` for a model stored with white space in an ID, as before the rule), and half a pair as `InvalidText` in every operation. **Not chosen:** the rule everywhere, also of what is stored: a model stored with such an ID answered `500` at its export and refused every import into it, where both worked, and the delete of such an object could not be undone, which is the loss that the inverses exist to prevent.

The model's own Archi ID is in no IRI and no address, which hold the model ID of the storage, so `.`, `..`, and a long ID are no problem there. A model ID is the app-api's own: unreserved characters, at most 200, and never `.` or `..` (`isModelId`). The pattern of a model ID in the route contracts still takes `.` and `..`, as it is part of the generated client; a request that names one finds no model (`404` `ModelNotFound` on every route of a model; `403` with end users, where the authorization answers first).

A model stored before this rule with such an ID is not changed by it: its export is refused when it is imported into WebArchi again (`ModelCheckFailed`), while Archi opens it, and an object with an ID of more than 200 characters can be named by no route, as before.

**The repair of such an ID** (issue #372, 2026-12-09). The validation of a model names every object whose ID no new object may have (`invalidIds` beside the issues, whatever checks are asked: its kind, ID, class, name, problem, and version, since no address names an object with a long ID), and the operation `changeId` gives one of them a new ID in place, with an inverse ([ADR-0014](0014-operations-api.md), "A new ID for a stored object"). After it the object is read by its address, and the export imports again.

5. **The form of the repair.** **Chosen:** an operation of the operations route, with its inverse, which the client sends for each object. **Not chosen:** a step of the validation that repairs: a GET writes nothing (`AGENTS.md`); a new model from a template, the only way until then: every object gets a new ID; new IDs for all such objects at once: one operation per object keeps the inverse and the client's choice of the ID as they are for a create.
6. **Which objects.** **Chosen:** only an object whose stored ID no new object may have; a `changeId` that says it restores, as the inverse does, takes any. **Not chosen:** any object: an ID is the identity by which an import that updates and every other copy of the model find the object (Archi's model importer matches by ID), so a new ID for a good one would part them without a word.
7. **The export of a model with white space in an ID.** **Chosen:** it stays `500` `StoredModelInvalid`, and its message names the IDs (five at most) and the repair: a file writes references as IDs separated by white space, so it cannot hold the model, which is what the code says; the validation names the objects and `changeId` repairs them. **Not chosen:** a new code or a `4xx` status: a change of the contract of the export for a state that the validation now names; a file with the references broken.
8. **Where the validation names them.** **Chosen:** a list `invalidIds` beside the issues, answered whatever checks are asked. **Not chosen:** a ninth check of the Validator: the checks are those of Archi's Validator, each with its preference and its texts in the web, so a check of WebArchi's own would change the web's Validator panel, and a validation of some checks only would not name these objects.

**Classes.** Concepts keep their `am:` classes (ADR-0006). The tool classes get `mdl:` classes named after `archimate.ecore`, such as `mdl:Folder`, `mdl:Profile`, `mdl:ArchimateDiagramModel`, `mdl:DiagramModelArchimateObject`, and `mdl:DiagramModelBendpoint`, plus `mdl:Model` and `mdl:Image`. Their abstract supertypes (`mdl:DiagramModel`, `mdl:DiagramModelObject`, `mdl:Connectable`, …) appear as `rdfs:subClassOf`, so shapes can target them.

**Predicates.**

- Names are `rdfs:label` and documentation is `dcterms:description` on every resource, as for concepts in ADR-0006. The other concept attributes keep their `am:` predicates.
- Every other attribute or reference of the tool structure is `mdl:` plus the feature name of `archimate.ecore`, such as `mdl:fillColor`, `mdl:textAlignment`, `mdl:archimateElement`, `mdl:viewpoint`, and `mdl:purpose`. Where one feature name means different things in different classes, it is qualified: `Folder.type` becomes `mdl:folderType`, the figure of `DiagramModelArchimateObject.type` `mdl:figure`, `DiagramModelConnection.type` `mdl:connectionStyle`, and the diagram ends `DiagramModelConnection.source` and `target` `mdl:connectionSource` and `mdl:connectionTarget`. The generator fails on any other clash.
- The bounds of a diagram object are its own attributes: `mdl:x`, `mdl:y`, `mdl:width`, and `mdl:height`.
- Datatypes: `EString` is `xsd:string` (an empty string is a value of its own), `EInt` is `xsd:int`, and `EBoolean` is `xsd:boolean`. `FolderType` values are SKOS concepts (`mdl:FolderType-business`), as the value lists of ADR-0006 are.
- References point to the IRI of the resource. The profiles of a concept use `mdl:profile`.

**Structure and order.**

- Every contained resource has `mdl:container` with the IRI of what contains it. The list it belongs to follows from its class. A folder holds subfolders, and concepts and views; a view or diagram object holds diagram objects; a diagram object holds the connections that start at it.
- Every resource in a list has `mdl:position`, an `xsd:int` from 0. Positions record the order of folder contents, diagram children (the z-order), connections, bendpoints, properties (which may repeat a key), features, and metadata entries. RDF lists were rejected: they cost two triples per item and make edits rewrite a chain.
- `targetConnections`, which Archi stores but which follows from the connection targets, is not stored as a list. Each connection has `mdl:targetPosition`, its place in the list of its target, and reading rebuilds the lists from that. A file whose lists disagree with the connection targets is not round-tripped exactly; Archi never writes one.

**What is left out.**

- Values equal to their default, as in Archi's files; reading fills in the defaults.
- The delegated features (`DELEGATED_FEATURES`), which hold no data.
- The model version: the stored model is the migrated model, and the export writes the version that Archi writes.

**Images (decision K).** Each image is an `mdl:Image` with `mdl:model` and `mdl:imagePath` (the path in the archive, as `imagePath` attributes use it). Since the user's revision of 2026-10-09, it holds one of two forms:
- an SVG image (a path ending with `.svg`), as its SVG source in `mdl:imageSvg` (`xsd:string`), so that it reads and compares as code. That applies only when the UTF-8 encoding of the text gives back the exact bytes of the file and the text holds no U+0000, which PostgreSQL text cannot store;
- any other image (PNG, JPEG, GIF, BMP, TIFF, ICO, the formats that Archi's image manager accepts besides SVG), and an SVG that fails those conditions, as its bytes in `mdl:imageData` (`xsd:hexBinary`). Archi models carry such images, and the export must give back their exact bytes.

New images in WebArchi are preferably SVG. A shape (`sh:xone`) requires exactly one of the two forms. An image larger than 2 MiB is refused with a reason; the hexadecimal form doubles its size in the request. Since the user's revision of 2026-11-14 the limit is 8 MiB, so that Archi models with larger images import (the ADR index, "Other decisions").

**Images added in WebArchi** (iteration 15, workset 3) follow Archi's archive manager (`ArchiveManager.addByteContentEntry`):
- the operation `addImage` takes a file's bytes and a path in Archi's form (`images/_` and 22 characters, with the file's extension), which the client gives, as it gives the IDs of new objects (ADR-0014);
- bytes that the model holds already keep their path: the operation changes nothing and answers that path. A stored value is found by its exact literal, in its hexadecimal form and, for the text of an SVG file, in its SVG form. In a compound, an operation after such an `addImage` that names the path asked for (`setFormat`, `createProfile`, `setProfile`) takes the path that the model holds, so that an edit whose dry run told a new path still works when another session stored the same bytes meanwhile;
- a PNG, JPEG, GIF, BMP, TIFF, or ICO file is recognised by its first bytes, and an SVG file by its text;
- `deleteImage` deletes an image that no diagram object or specialization shows. Archi drops such images when it saves; WebArchi keeps them until they are deleted, and the export writes only the images in use. Its inverse puts the image back as it was (`addImage` with `restore`), without the check of the format and without taking the path of the same bytes, since an imported model may hold either;
- a path rarely gets other bytes, as every new image gets a path of its own, but a deleted image frees its path for an `addImage` or a paste. The image route therefore answers an image with an ETag of its bytes, which the browser checks again (`no-cache`, 304 when they are the same), rather than as immutable.

**Provenance.** The model resource gets `prov:wasAttributedTo` (the actor; a single local actor `<SEMANTIC_BASE_IRI>actor/local` until decision H is worked out), `prov:generatedAtTime` (`xsd:dateTime`), and `dcterms:source` (the file name, when the import gives one). How later changes are recorded is decision B.

**Templates (iteration 17).** A model kept as a template for new models (Archi's `.architemplate`) is stored as a model whose model resource has a second class, `mdl:Template` (`rdfs:subClassOf mdl:Model`), with the template's name as `dcterms:title` and its description as `dcterms:abstract`, since both may differ from the name (`rdfs:label`) and purpose (`dcterms:description`) of its model, and the path of its key thumbnail as `mdl:keyThumbnail`. Its thumbnails are `mdl:Image`s of the model under `Thumbnails/<n>.png`; the `.archimate` export leaves them out, as it writes only the images in use. The mapping of the model ignores the second class, and a template counts in the capacity budget as any model. The model list leaves templates out (`commit-summary-iteration17-templates-io.md`); `GET /api/templates` lists them by their class, with the numbers of their thumbnails from the image paths of the dataset, and the template routes save a model as a template with new IDs, add and download `.architemplate` files, change the name and description, and delete a template (`commit-summary-iteration17-templates-api.md`). The model routes still reach a template's model by its ID: they read it, an operation edits it, and `DELETE /api/models/:id` deletes it with its thumbnails; the web reaches templates through the template routes only, as the model list leaves them out. Such an edit keeps the template a template: the stored triples that an edit compares leave out the classes outside the mapping, as they leave out the provenance (`commit-summary-iteration17-codex-review-fixes.md`).

**The import** (`POST /api/models/import`, workset 6) takes the file as `application/octet-stream`, with the file name as `fileName`.
- It opens the file as Archi does (`loadArchimateFile`) and refuses a file that Archi's model checker finds problems in, because Archi would not save it.
- It maps the model under a new random model ID (a UUID), stores the images that the model uses, adds the provenance, and writes everything through the model store.
- It answers `201` with the model ID, the counts, the warnings, and the compatibility handlers that ran, and a `location` of `/api/models/<id>`.
- Text directly in the element of an object, other than white space, is no feature of its class: it is left out, as Archi leaves it out, with the warning `UnexpectedText`, once for an element, where Archi says nothing (issue #326). Every loss of the reading has its warning.
- Every refusal has a reason code:
  - `400`: `InvalidFile` (with the problems found), `ModelCheckFailed` (with the checker report), `UnknownValue`, `DuplicateIri`, `UnresolvedReference`, `InvalidValue`, or `ValidationFailed` (with HealthyData's violations);
  - `400` `ModelCheckFailed` with the problem `InvalidIdentifier` for an object whose ID no file, IRI, or address can hold: white space, half of a surrogate pair, `.` or `..`, or more than 200 characters (issue #326; "Which IDs an object may have", above);
  - `400` `InvalidFile` for an exchange file that the XML library cannot validate at all, such as one whose DOCTYPE declares an entity that the text uses: the library raises its base error class for it, with one message and without details, which the validation takes as its verdict on the file (issue #326). libxml2 gives that answer for a failure of its own at the validation too, which the library does not tell apart; any other error of the base class, at the parsing or the validation, is no verdict on the file and stays a failure. It was answered as `500`. No external entity is loaded, and an entity that expands without end is refused before it is expanded;
  - `400` `InvalidFile` with the problem `NestingTooDeep` for a file whose elements nest deeper than 256 levels (`MAX_XML_DEPTH`, issue #290, 2026-12-03). This limit is WebArchi's own: Archi reads a trusted local file and sets none, while here the file is an upload, and the cost of reading it grows with the depth, with its square before the limit, so that a hundred thousand nested elements, some kilobytes as an archive, kept the app-api busy for most of a minute. 256 is libxml2's default limit, which holds for an exchange file through its validation too; since issue #360 such a file is refused before its validation, with the problem `NestingTooDeep` and the sentence of a model file, where it was a `SchemaViolation` in libxml2's words. The manifest of a template has the limit too, and answers as any manifest that cannot be read. A model of Archi nests a few levels. A model that nests deeper can no longer be imported; the edits leave none that WebArchi would export so (issue #360, [ADR-0014](0014-operations-api.md), "The limits of an operation"). And the limit bounds the cost of a wide file at that depth without removing it, which the unpack limit bounds, below;
  - `400` `InvalidFile` with the problem `NestingTooDeep` for a model whose objects lie deeper in its file than 252 levels (`MAX_OBJECT_DEPTH`; issue #360, 2026-12-06): a file that the readers take, whose deepest object lies at 253 or deeper. The model, the template, or the exchange file is refused whole, before anything is stored, with a sentence that names the object, with a long ID shortened, and its depth. It is the limit at which the edits leave the objects of a stored model, so that any object of a stored model can get a part, such as its documentation, one level below it, and the model's export opens again as a model file and as an Open Exchange file, which writes a diagram object up to a level deeper and its style three levels below it ([ADR-0014](0014-operations-api.md), "The limits of an operation"). The import into a model refuses a result that it makes so deep with `400` `NestingTooDeep`, as the edits do, and leaves an object that a model stored before the limit held so deep already where it was;
  - `400` `InvalidFile` with the problem `ArchiveTooLarge` for an archive that declares more than the app-api's limit when unpacked, its model and images together, and with the problem `TemplateTooLarge` for a template (issue #294, 2026-12-04). The limit is the one on the file itself (`WEBARCHI_IMPORT_MAX_BYTES`), so that an archive holds no more to read than the largest plain file; the refusal comes before the entry that passes the limit is unpacked, and its message is the limit's sentence, as for the nesting. The same problems refuse an archive whose directory declares more than 10,000 entries, before the directory is walked (`MAX_ARCHIVE_ENTRIES`, issue #358, 2026-12-08), with the sentence of that limit. The limit bounds the bytes unpacked; the work of unpacking them has bounds of its own since issue #358 ([ADR-0010](0010-models-per-dataset.md), "The work of reading an upload"). The number and its measured cost are in [ADR-0010](0010-models-per-dataset.md);
  - `400` `InvalidFile` with the problem `ArchiveError` for an archive with a compressed entry whose stream holds more than the entry declares (issue #358, 2026-12-08): the entry is inflated no further than its declaration, and the archive is refused as a broken one, which no writer of an archive makes; until then the entry was inflated to the end of its stream, whatever it declared. A template whose own entry does so is refused with the problem `NotATemplate`, as any template that cannot be read. The problems of a refused file, and the warnings of an accepted one, list the first 100, its errors first when the list is cut, and then one, `IssuesNotListed`, that says how many more there are ([ADR-0010](0010-models-per-dataset.md));
  - `500`: `StorageRejected`, when HealthyData refuses the request itself without SHACL violations, which is a defect of the app-api that a retry does not cure;
  - `413`: `ImageTooLarge`, `ModelAboveCapacity`, `RequestTooLarge`, or `RequestBodyTooLarge` (the file is above `WEBARCHI_IMPORT_MAX_BYTES`, 32 MiB by default). `ModelAboveCapacity` comes from the reading of the file for a model whose own triples are more than the store's capacity (the capacity budget, or HealthyData's own limit where it is lower; ADR-0010), with the sentence "The model of the file has N triples; …", and from the store for a model with its provenance (issue #358);
  - `415`: `UnsupportedMediaType`;
  - `507`: `DatasetFull`;
  - `503`: `ValidationTimeout` or `StorageUnavailable`; and `FileReadTimeout`, `FileReadOutOfMemory`, or `FileReadBusy` for a file that the app-api's reading process did not read within its time, its memory, or its wait, or that found the most readings waiting already (issue #358, [ADR-0010](0010-models-per-dataset.md)). The import of a template and the import into a model answer the same.

**The list and the export** (workset 7) only read.
- `GET /api/models` lists the models under the base IRI of the installation: the subjects of type `mdl:Model`, with their ID, name, source file, and import time.
- `GET /api/models/:id` gives the same summary of one model; the import answers it as the `location` of a new model.
- `GET /api/models/:id/export` reads the model through the model store and maps it back. It writes the model as Archi saves it (`writeArchimateFile`): an archive when the model uses images, plain XML otherwise. The download is named after the imported file, or the model name.
- It answers `404` `ModelNotFound` for an unknown ID, and `500` `StoredModelInvalid` when the stored triples do not form a model that Archi would save.
- Route IDs and model IRIs are translated in one place: `modelIri` and `modelIdOf` of `packages/model-rdf`.
- Measured on the smoke stack, the exports of Archisurance, the kitchen sink, and `model_zipped` take 23–180 ms. Each export imports again as the same model, and its second export is byte for byte the first.

**The demo model** (installation profile `demo`, workset 9) is Archisurance, stored by `packages/semantic-install` through the same mapping as an import (`modelToTriples` of `packages/model-rdf`).
- Its model ID is fixed (`demo-archisurance`), so that a repeated installation finds it. The installer compares the stored triples of the model with the expected ones, as it does for the assets: it adds what is missing and replaces what is stale, and changes nothing when the model is current.
- Its provenance is `prov:wasAttributedTo <SEMANTIC_BASE_IRI>actor/installation` and `dcterms:source "Archisurance.archimate"`, without `prov:generatedAtTime`: a time would differ at every installation and make the model stale.
- The installer and the app-api must use the same `WEBARCHI_SEMANTIC_BASE_IRI`; otherwise the app-api does not list the demo model.
- It is listed and exported like an imported model. An import of the same file gives a second, separate model under a random ID.

**Writing and reading.**

- An import is one atomic write: `POST /triples/batch` in `all-or-nothing` mode. HealthyData validates the resulting dataset once and commits every triple or none, without the mutation token. `POST /triples/transaction` (a dry run and a commit, so two validations, and the token) stays for changes that delete triples. Since the follow-up of iteration 4, the WebArchi stacks run HealthyData with incremental validation (`main` `a896b3c`): a validation then covers what the write can affect, not the whole dataset (development agreements §3).
- Before writing, the app-api (`apps/app-api/src/models/model-store.ts`) checks:
  - that the model alone fits within the capacity budget of a dataset (ADR-0010, `WEBARCHI_DATASET_TRIPLE_BUDGET`, 200,000 by default), or within the triple limit of `GET /validation/capabilities` when that is lower. HealthyData has no count of the stored triples, so a dataset that other models have filled is reported by HealthyData's own refusal (HTTP 503, mapped to `DatasetFull`).
  - that the request fits within the body limit. The WebArchi stacks raise that limit to HealthyData's maximum of 64 MiB (`HTTP_BODY_LIMIT_BYTES`, and `HEALTHYDATA_BODY_LIMIT_BYTES` for the app-api). Archisurance is about 1.5 MB as a request; a model near the triple limit about 50 MB.
- Reading a model takes all subjects with `mdl:model` set to the model IRI, plus the model resource itself, without RDF metadata, which HealthyData returns faster. The kind of each object (IRI, or literal of which datatype) follows from its predicate in the mapping (`objectKindOf` of `packages/model-rdf`). Without metadata, HealthyData returns IRIs and text from the same table.
- Measured on the smoke stack (HealthyData `main` `e4bbfa1`), Archisurance is written in 1.9 s, read back in 0.13–0.22 s, and canonically equal. An empty string is stored and returned unchanged.
- HealthyData `main` `e4bbfa1` refused a value whose stored size was above about 2.7 KB, with HTTP 500. Every OneDB value table had a `UNIQUE ("value")` btree constraint, and PostgreSQL limits a btree index entry to 2,704 bytes.
  - That blocked images and long documentation.
  - HealthyData pull request #20 (`main` `993c2da`) keeps variable-length values unique with an exclusion constraint over a hash index, and passes the `code` of an error on.
  - On it, the kitchen sink (an image of 21 KB), `model_zipped` (26 KB and 6.5 KB), and Archisurance with a documentation of 60,000 characters are written and read back equal.
  - The model store recognises the triple limit and the time limit by that `code`.
- `packages/model-rdf` holds both directions (`modelToTriples` and `triplesToModel`), without HealthyData. Reading back:
  - fills in the defaults, sets the model version that Archi writes, and orders lists by `mdl:position`;
  - rebuilds `targetConnections` from the connection targets and `mdl:targetPosition`;
  - gives every diagram object bounds: bounds at their defaults are not stored, and Archi's editor relies on bounds being there, so absent bounds become `0, 0, -1, -1`;
  - ignores predicates outside the mapping, such as the provenance of the model;
  - refuses triples that do not form a model, with a reason code: a resource without a known class, Archi ID, or position, too many values, a duplicate position, a reference outside the model, or a resource of the model that the model does not reach.
- An access type or junction type outside its value list cannot be stored (`UnknownValue`). Archi's files allow any integer or text there, but Archi's editor never makes one.

**Diagram storage (decision A).** This mapping stores everything as triples, option (1) of decision A, as the development agreements prefer while the budgets allow it. The geometry and style of diagram components are plain predicates of one resource each, so a compact form (option 2) would change only those predicates.

**The generated table, vocabulary, and shapes** (workset 3).

- `packages/core/src/generated/rdf-mapping.ts` holds the table: `RDF_CLASSES` (the RDF class and IRI kind of every stored class), `RDF_FEATURES` (per feature of each declaring class: a literal with its datatype, a value from a value list, a reference, contained resources with the IRI segment of objects without an Archi ID, inlined, derived, or omitted), and `RDF_TERMS` (the structure terms).
- The whole `mdl:` vocabulary is generated (`assets/generated/modelling.ttl`); the hand-written `assets/modelling.ttl` of ADR-0006 is gone. Every class of `archimate.ecore` outside the language that a stored class is or inherits from gets an `mdl:` class with its supertypes, except Archi's Java interfaces `Adapter` and `Cloneable`; `ArchimateModel` is `mdl:Model`. A feature of a class that no concrete class inherits (`Lockable.locked`) is not mapped. A predicate has `rdfs:domain` only when a single tool class uses it.
- Three predicates are shared by features with one meaning: `mdl:value` (the value of a property or feature), `mdl:textPosition` (the place of the text in a figure or along a connection), and `mdl:imagePath` (diagram objects, profiles, and `mdl:Image`). The name of a feature (`Feature.name`) is `rdfs:label`, as every name. The folder types are the SKOS scheme `mdl:FolderTypes` with Archi's labels.
- The shapes of the tool structure (`assets/generated/modelling-shapes.ttl`) come in two kinds:
  - **On classes**, what every resource must have: one `mdl:model` (an `mdl:Model`); one `mdl:container` (an IRI) for every contained resource and one `mdl:position` (an `xsd:int` from 0) for every resource in a list, concepts included; one non-empty `mdl:archiId` for every `mdl:Identifier`; the element or relationship, both ends, and the `mdl:targetPosition` of diagram components, as Archi's model checker requires; the path and bytes of an image; and at most one name and documentation, as literals.
  - **On predicates** (`sh:targetSubjectsOf`), the other values: at most one, of the right datatype, value list, or class. Such a shape sees only the resources that store its predicate, so values left at their default add no focus nodes. In a measurement with shacl-engine on 20,000 diagram objects with bounds (200,000 triples), validation took 0.56 s without shapes; fifteen predicate shapes added 1.05 s, the same constraints on classes 2.7 s, and predicate shapes that also check the class of the resource 2.3 s. The predicate shapes therefore do not check the domain.
- **Text is checked as a literal, not as `xsd:string`.** shacl-engine 1.1.2, which HealthyData validates with, checks `xsd:string` with the pattern of rdf-validation 0.1.1. That pattern lacks the Unicode flag, so it refuses every character outside the Basic Multilingual Plane: a name with an emoji or a musical symbol would make the whole import fail (confirmed on HealthyData `main` `e4bbfa1`). Shapes on text therefore use `sh:nodeKind sh:Literal`, for the concepts of ADR-0006 as well. `packages/model-rdf` writes all text as `xsd:string`; when it reads, it gives a stored value the datatype that its predicate has (`storedObject`) and does not check the datatype it was stored with, so only the writers of model triples (the app-api and the installer, by their write scope) keep text `xsd:string` (corrected by issue #134). Integers, booleans, and image bytes keep `sh:datatype`.
- SHACL does not check that positions are unique within a list or that a container holds the right classes; the app-api guarantees both.

## Consequences

- Triple counts under this mapping, as `packages/model-rdf` maps the models (the estimate before it was built differed by less than 0.3 %):

  | Model | Resources | Triples |
  | --- | --- | --- |
  | Archisurance | 826 | 7,082 |
  | Kitchen sink (with four small images) | 461 | 3,891 |
  | Large model of iteration 3 | about 74,600 | 593,472 |

  With the default limit (250,000 triples, about 233,000 left after the semantic assets), a model can have about 40 % of the large model, roughly 4,000 elements with their relationships and views. The measurements of workset 10 and the ADRs for A and E decide whether that is acceptable, or whether diagram storage, the rules, or the limit change.
- Every resource carries `mdl:model`, `mdl:container`, and `mdl:position` (one triple each), which makes reading a model, deleting it, and showing a folder or view simple queries.
- Positions in IRIs (`property/0`) keep imports deterministic; an edit that reorders a list changes positions, not IRIs.
- The mapping table and the shapes come from the generator, so a new Archi version extends the mapping without hand work.
