# 0011. Read models over HealthyData

- Status: Accepted
- Date: 2026-10-10
- Decides: the routes and the query plans of the read models of iteration 5 ([development-plan.md](../development-plan.md), iteration 5), within the development agreements §2 (bounded and measured HealthyData calls) and §9 (reading writes nothing)
- Amended: 2026-12-30 (issue #656): each conditional read names the last change that its answer holds
- Builds on: [ADR-0007](0007-rdf-mapping-of-models.md) (the RDF mapping of models), [ADR-0010](0010-models-per-dataset.md) (several models per dataset)

## Context

Iteration 5 gives a client what it needs to browse a stored model: the model library, the model tree, a concept with its relations and the views that use it, the content of a view, and the search of the model tree. The models are stored as triples in HealthyData (ADR-0007), several models per dataset (ADR-0010).

What applies:

- **The agreements:**
  - GET routes write nothing, and navigating only reads; what computes on a GET does so on demand, with its bound in this ADR (`AGENTS.md`, development agreements §2);
  - a read model makes a bounded and measured number of HealthyData calls, and reports them through `Server-Timing` (development agreements §2);
  - pages hold at most 1000 subjects (`MAX_PAGE_SIZE` of `@webarchi/healthydata-client`); 100 until HealthyData `main` `1faecc6` allowed larger pages (2026-10-11).
- **What HealthyData offers** (`main` `a896b3c`):
  - `GET /triples` with filters on subject, predicate, and object;
  - `POST /triples/subjects/search`, which returns the whole graph of every subject that matches all patterns, each pattern with a set of objects;
  - no read of a set of subjects by IRI, no text search, and no count.
- **What the mapping offers.** Every resource carries `mdl:model`, `mdl:container`, and `mdl:position`, and every resource with an Archi ID carries `mdl:archiId`. Concepts refer to their ends through `am:source` and `am:target`, and diagram components to their concept through `mdl:archimateElement` or `mdl:archimateRelationship`. The kind of a resource is in its IRI (`<model IRI>/<kind>/<archiId>`).
- **The cost of a call**, measured on the smoke stack (refinement of iteration 5): 7–60 ms. The contents of all 26 folders of Archisurance take 4 calls (0.12 s), and the whole model 9 calls (0.17 s).
- **Archi IDs are unique only within a model.** Archisurance uses short IDs, and the smoke stack holds it twice.

## Decision

### Routes under the model

Every read route of a model's content is under `/api/models/:modelId`. The IDs of concepts, folders, and views are their Archi IDs. All routes only read. They are GET routes, but for the snapshot of a selection, a POST since a selection can be longer than an address holds (added in iteration 14).

| Route | Contents | HealthyData calls |
| --- | --- | --- |
| `GET /api/models` | the model library (exists since iteration 4) | 1, plus pages; beside it, 1 for the caller's grants (since iteration 20, at the same time since the performance plan's F8) |
| `GET /api/models/:modelId` | the model: name, purpose, provenance, properties, metadata, and profiles (specializations) | 2, plus pages |
| `GET /api/models/:modelId/tree` | the top-level folders, in model order | 1, plus one per folder |
| `GET /api/models/:modelId/tree/:folderId` | one folder and its contents, sorted as Archi's model tree, with the text of a folder's label expression (since iteration 8) | 5, plus one per subfolder, plus two per folder above it, plus chunks; with a label expression, up to 3 more |
| `GET /api/models/:modelId/tree/:folderId/label-preview?expression=` | the text that the folder's first concept or view, by name, would show with the expression as the folder's label expression, for the preview of the Label tab (added in iteration 13) | 3; with an expression, up to 3 more |
| `GET /api/models/:modelId/concepts/:conceptId` | a concept: name, documentation, properties, specializations, and for a relationship its ends and attributes | 3 |
| `GET /api/models/:modelId/concepts/:conceptId/relations` | "Model Relations": the relationships with the concept as source or target, and whether a view shows each (since iteration 7) | 4 |
| `GET /api/models/:modelId/concepts/:conceptId/views` | "Used in Views": the views with a component that references the concept, with the text of their folders' label expressions (since iteration 8) | 3, plus one per nesting level of those components, plus two per level of the folders of those views; with a label expression, up to 4 more |
| `GET /api/models/:modelId/views/:viewId` | the whole content of a view in one response, ready to render, with the concepts it references, the images of their specializations, and the rendered label of every component with a label expression (both since iteration 8) | 3, plus one per further level of contained resources, plus one per level that refers to a concept or view not met above it (since the performance plan's F5, #248); with label expressions, up to 9 more, plus chunks |
| `GET /api/models/:modelId/views/:viewId/image` | the view drawn as a standalone SVG document, as Archi's "Export View As Image…" draws it, with the images it shows as data URLs; computed on demand (below; added on 2026-10-28, `commit-summary-view-image-route.md`) | the reads of the view and of the model, each with its own check, plus one per image that the view shows (two when the image is missing), at most 1,000 images (2,000 calls), 12 at a time (below; issue #294) |
| `GET /api/models/:modelId/views/:viewId/label-preview?component=&expression=` | the label that a component of the view would show with the expression, for the preview of the Label tab (added in iteration 13) | the reads of the view without its labels; with an expression, up to 9 more, plus chunks |
| `GET /api/models/:modelId/image?path=` | the bytes of one image of the model (ADR-0007), for the figures that show it, with its media type from its bytes; cached by the browser, as the bytes at a path never change (added in iteration 8) | 1; 2 when the image is missing |
| `GET /api/models/:modelId/images` | the path and size of every image of the model, the smallest first, and whether an object shows it, for the image gallery (added in iteration 13) | 2, plus chunks |
| `GET /api/models/:modelId/profiles` | every specialization of the model in its order, with its image, how many concepts have it, and its version, for the Specializations Manager (added in iteration 15) | 3, plus chunks |
| `GET /api/models/:modelId/search` | the search of the model tree | one per class group, plus pages, plus the profiles, the properties (with property criteria), the ends of relationships outside the result, the use of the matches in views, and the features of the folders (since iteration 8), in chunks; with a folder's label expression, up to 3 more, plus chunks |
| `GET /api/models/:modelId/find` | the find of Find/Replace in the model tree: the matches of a name in the order of the tree, with their folders, and the next one after an object (added in iteration 14) | the reads of the search without its criteria: 1, plus one per class group, plus the profiles, plus pages, plus the features of the folders in chunks; with a folder's label expression, up to 3 more, plus chunks: the properties of every concept and view below a folder with one, and of those folders |
| `POST /api/models/:modelId/views/:viewId/snapshot` | the snapshot of a copy: the selected components of a view with their nested ones and connections, the concepts they show in full, and their specializations; a paste into another model reads the images itself (added in iteration 14) | the reads of the view, plus one for what the concepts hold, in chunks |
| `GET /api/models/:modelId/tree-path/:objectId` | the folders above a folder, concept, or view, to show it in the model tree (added in iteration 7) | 1, plus one per folder level |
| `GET /api/models/:modelId/property-keys` | the keys of the user properties, for the search filter (added in iteration 7) | 1, plus pages |
| `GET /api/models/:modelId/property-key-usage` | every key of the user properties with the number of properties that use it, the model's metadata aside, for the Properties Manager (added in iteration 15) | 1, plus pages |
| `GET /api/models/:modelId/property-values?key=` | the values used with a property key, which the properties table offers when a value is edited (added in iteration 10) | 1, plus pages |
| `GET /api/models/:modelId/versions?ids=` | the versions of up to 100 folders, concepts, and views, for an edit of a selection in the model tree, whose nodes carry no version (ADR-0014; added in iteration 10), each with its name from the same read, for an edit that derives a new name from it, as a replace does (since iteration 14) | 2, plus pages |
| `GET /api/models/:modelId/validation?checks=` | the issues of Archi's Validator in the whole model, of the asked checks, with the model's last change (added in iteration 16; below), and, whatever checks are asked, the objects whose ID no new object may have, with their versions (`invalidIds`, issue #372; computed from the triples read) | 2, plus one per page of the model's subjects; the read is repeated once when the model's own triples changed in between |

"Plus pages" counts the extra pages of a result above 1000 subjects (above 100 until 2026-10-11). "Plus chunks" counts the extra searches of a large set of objects: a set is searched in chunks of 200, in parallel, because HealthyData pages one search one page at a time (measured in iteration 5, [measurements/iteration05-reads.md](../measurements/iteration05-reads.md)). At most 12 HealthyData calls of one read run at the same time (`CALLS_AT_ONCE`): every read has its own permits, which all its calls share. The image of a view holds the reads of its images to the same 12, and an edit its reads (ADR-0014), since issue #294. A route needs one more call when a lookup finds nothing, to tell a missing model from a missing concept, folder, or view. Every route but the image makes 2 more calls for the check of a read against the model's last change (below, since iteration 9), and repeats its calls once, with one more check, when a write came in between; the image of a view makes the checks of its two reads. The unit tests count the calls of every route against its row, over HealthyData in memory: `apps/app-api/test/reader.test.ts` those of the model, the tree, a folder, a concept with its relations and views, a view, and the path in the tree; `read-routes.test.ts` the property keys and values, the versions, and an image, through their routes; `validation.test.ts` the validation; and `read-bounds.test.ts` the others, the model library, the search, the find, and the snapshot among them, with what label expressions add to a folder, the views of a concept, a view, the search, and the find.

### A query plan per route, without a cache

Each route reads what it shows with targeted queries, and runs independent queries in parallel:

- **A folder** (`/tree/:folderId`), in five queries, plus one per subfolder:
  - its own triples;
  - its contents (`mdl:container`);
  - the diagram components that reference its elements (`mdl:archimateElement`);
  - the diagram components that reference its relationships (`mdl:archimateRelationship`), for the italics of concepts that no view uses;
  - the ends of its relationships by `mdl:archiId`, for their labels;
  - per subfolder, one query of one result (`limit=1`) on `mdl:container`, to know whether it has contents. Above 100 subfolders that flag is left out, and the client finds out on expanding.
- **A set of resources by ID:** one search on `mdl:model` together with `mdl:archiId` and the set of IDs. A literal in a search carries the datatype `xsd:string`, because HealthyData reads `"2"` as an integer.
- **Used in views:** the referencing components first. Their `mdl:container` shows in its IRI whether it is a view; for every container that is a component, one query per level walks up.
- **A view:** its triples, its first level of contained resources, and the profiles of the model, in parallel. Then the further levels with `mdl:container` and the set of containers of the previous level, until a level holds no resource with an Archi ID: bendpoints, properties, and features contain nothing. That covers diagram objects, connections, bendpoints, properties, and features; bounds are predicates of their object. The referenced concepts and views follow in one search by ID.
- **The labels of a view** (since iteration 8): a view without label expressions needs nothing more. Otherwise the app-api reads what its expressions name, and what the property values that they show name in turn, and renders the labels with the port of Archi's text renderers in core:
  - the properties of its concepts, with `property` or `properties`;
  - the model and its properties, with `$model`;
  - the folders of its concepts and of the view, with `$mfolder` or `$vfolder`;
  - the relationships of its concepts and their other ends, with a connection prefix such as `$serving:target`.

  Where several relationships of a concept match such a prefix, Archi takes the first in model order; the app-api, which does not know that order, takes the first by ID.
- **The label expressions of folders** (since iteration 8), as Archi's model tree applies them (`TreeModelViewer.getAncestorFolderRenderText`): a concept or view below a folder with a label expression shows that expression rendered, with its line breaks as spaces and at most 256 characters, unless it renders empty, and the tree orders by it. The search and "Used in Views" show the same text; "Used in Views" also when it is empty and longer, as Archi's table does.
  - The folder route finds the folder's own expression among its contents, and walks up the folders above it, two searches per level (their triples and their features), until a folder has one.
  - The search reads the features of all folders, which it reads anyway.
  - "Used in Views" walks up from the folders of the views.
  - With an expression, the app-api reads what it names, as for the labels of a view: the properties of the objects and their folders, and the model.
- **An image:** the triples of its subject, whose IRI holds the model and the path (ADR-0007). They carry its bytes in hexadecimal, or its SVG source.
- **The search:**
  - The concepts, folders, and views of the model, in one search per class group (`mdl:model` together with `rdf:type` and the classes of the group). The groups are the layers of the elements, each type of relationship, the views, and the folders, so their pages run in parallel.
  - With property criteria, one more search for the properties of the model.
  - The app-api filters the result.

The app-api keeps **no cache** of models:

- **Correctness:** other writers (the semantic installation, which replaces the demo model; HealthyData clients) change the data without the app-api noticing.
- **Cost:** the measured cost of a call does not call for one.

A read that takes several calls is not a snapshot: a write between two of its calls can mix two states. Since iteration 9 (workset 15), every read route of a model's content but the image reads the model's own triples before and after its calls. Every edit replaces the model's last change (ADR-0009, ADR-0014), the semantic installation replaces a demo model, and a delete removes a model, so equal triples, by their IDs, mean that no write came in between. When they differ, the read is repeated once, and the second answer stands. The export reads a model the same way: its own triples before and after the pages of its other resources.

Since the performance plan's F9 (#77), those reads are conditional, except the view's image as a download and the snapshot of a copy. Each answers an `ETag` and `Cache-Control: private, no-cache`. The `ETag` is a SHA-256 of three parts:

- the app-api's release: its revision, and a value of its start;
- the address of the read, its path and query;
- the model's own triples that the answer is of;
- the `access` answered to the caller.

Each of them also names the last change that its answer holds, in `x-webarchi-last-change` ([ADR-0019](0019-model-event-streams.md), issue #656), from the same triples and so without a call more. It is that of the state from which the read, or its repeat, began, also when the read settled on none. A `304` names it. So does a `404` for an object that the model does not have, by the state from which the first attempt began.

A request that names that `ETag` in `If-None-Match` (compared weakly, as nginx makes the `ETag` of an answer it compresses weak) is answered `304` after one call: the check of consistency's first read of the model's own triples. An answer in full therefore costs no call more. When a write came in between and the read was repeated, the `ETag` is of the state that the repeated read settled on, and none is answered when it settled on none. `If-None-Match: *` names any answer there is: the read goes on, and answers `304` once it has found one, or its error when there is none. An error answers no `ETag`. A changed grant or level changes the `access`, and so the `ETag` (ADR-0016). A release or a restart of the app-api changes it too, so an answer in another form is never taken for an unchanged one. The browser asks again with the `ETag` by itself, after the freshness of a read and on a return to the window.

### The queries are one module, for the reads and the edits

Since issue #315 (2026-12-26) the read models, the editor, and the deletion ask Trilibre through one module of queries over a client, `apps/app-api/src/models/model-queries.ts`: the subjects that have one of a set of objects, the resources with a set of Archi IDs, what a set of containers holds, and everything within a resource, level by level. Before it each had its own, which differed: the editor searched some sets in one search however large they were, which Trilibre refuses above its limit on the objects of a search.

- **A set is searched in chunks by every query,** 200 objects each and at once, and a subject that several chunks find is answered once, as one search answers it.
- **The permits are the client's, not the queries'** (`withinPermits`, `apps/app-api/src/healthydata/permits.ts`): the client that calls Trilibre takes one for each call, and everything else is built over it. A compound reads through an overlay of that client, and one read of the overlay can take several calls; permits around the queries as well would let a query hold one while its calls wait for another, and twelve such queries would wait for good. A call that still waits when its read or edit has answered is not started.
- **The check that a read saw one state** (above) is one function for the read models and for the read of a whole model (`apps/app-api/src/models/one-state.ts`). A read that fails is checked too, as it may have seen half of a write, such as a relationship without the end that the write removed between two calls: it is repeated when a write came in between.
- **A failure of the storage ends a read at once,** without the check and without a repeat, and is the error that the log names. It says nothing of the state: every call of a read asks Trilibre by a filter, which answers nothing for what a write removed, and a cursor is a place in the order of the IDs, so no write makes a call fail. Until issue #315 the read models checked and repeated such a read as well: a Trilibre that did not answer cost a second timeout, and the log named the check in place of the read that failed. The read of a whole model passed the failure on, and now both do. What is given up is the repeat of a read that timed out while a write kept Trilibre busy; the answer asks the user to try again.

No bound of the route table changes by it.

### Labels and order of the model tree, as Archi has them

This follows Archi's `TreeModelViewer` and `ArchiLabelProvider`. The app-api returns the nodes ordered and labelled, so that every client shows the same tree.

- **Order:**
  - folders before other nodes;
  - the top-level folders in model order;
  - user folders and other nodes by label, with a collator: Archi uses Java's `Collator` for its default locale, with alphanumeric sorting off by default. WebArchi uses `Intl.Collator('en')`, its closest equivalent; the two can differ for rare characters, which the tests record;
  - nodes with an equal label in model order.
- **Label:** the name, with line breaks replaced by a space. Without a name, the label is Archi's default name of the class: "Business Actor", "Assignment relation", "View". These names are derived from the Archi sources by a generator.
- **Relationship:** the tree text is "label (source label - target label)". It is sorted by its own label, as Archi sorts it.
- **Concept that no view references:** it gets `usedInViews: false`, which Archi shows in italics.
- **Every node** carries its kind (folder, element, relationship, or view), its class, its stored name, its label, and its specialization (the primary profile), for the icon.

### Search

The criteria follow Archi's `SearchFilter`:

- text in the name, the documentation (the purpose, for the model), or property values, optionally only for chosen property keys;
- filters on concept types, specializations, and views;
- match case.

Without match case, the comparison ignores case, as Archi's does.

The response holds the matching nodes and the ancestor folders of each, so that a client can show the filtered tree. "Show all folders" is a client option.

Regular expressions, which Archi's search offers in Java's syntax, are matched in RE2's syntax with `re2js` (since iteration 7, `commit-summary-iteration07-tree-filters.md`), a deviation from Archi. A pattern from a request, evaluated in the app-api by JavaScript's own engine, could take exponential time, and JavaScript cannot interrupt a running match; RE2 matches in linear time. RE2 has no backreferences or lookaround: the search refuses such a pattern as `InvalidSearch`, with RE2's reason, and lookbehind among them, which `re2js` matches only with an opt-in flag that the search does not set. Without match case, case is ignored for all Unicode letters, where Java's `CASE_INSENSITIVE` ignores it for ASCII only. A pattern holds at most 500 characters, as every search text does.

### The validation reads the whole model, on demand

The validation (iteration 16) needs the whole model: an unused element is one that no view shows, and a duplicate one that another element of its class shares the name of. It reads the model as the export does, in one search of all the model's subjects between two reads of the model's own triples (`ModelStore.read`), maps it back, and runs the checks of `core` with the relationship rules installed in OneDB. It is the one read route that reads a whole model, which the alternatives below reject for navigation; the validation is not navigation: a client asks for it when the user validates or opens the Validator, as Archi validates on "Validate Model" and when its Validator view opens. The classic workbench reopens a Validator that the user left in its layout, and that Validator validates while the model opens; browsing a model never asks for it. Its budget is the export's: within 1 s for a model of Archisurance size, and within the hard limit of 10 s at the capacity budget (development agreements §9); the checks take at most 2 s on the large model.

### The export writes other formats from the same read

The export (`GET /api/models/:modelId/export`) reads a whole model in the same way, and since iteration 17 writes it in the format asked: the `.archimate` file that Archi saves (the default), or, with `format=exchange`, the Open Group Exchange Format 3.1 as Archi's exporter writes it, validated against the format's XSDs before it is answered unless `validate=false`, or, with `format=csv`, Archi's three CSV files in one zip. The format changes nothing of the read: the same calls, the same check of the model's own triples, and the export's budget. The writing and the validation are computation in the app-api, measured with the read ([measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md)). Like the validation, an export is no navigation: a client asks for it when the user exports.

The export of a template (`GET /api/templates/:templateId/export`, iteration 17) reads the template's model in the same way and writes Archi's `.architemplate` file, the model with its thumbnails. A template's mark is read before the model (#560): the first call reads the template's own triples, and an ID that is no template answers `404` `TemplateNotFound` after it. Those triples are also the first of the two reads of the check, so the download takes 2 calls, plus one per page of the model's subjects, and the pages and the second read once more when a write came in between. The mark that counts is that of the state that was read. A new model from a template (`POST /api/models` with `templateId`) reads the template in the same way. `apps/app-api/test/templates.test.ts` counts the calls.

### The image of a view is drawn on demand

The image of a view (`GET /api/models/:modelId/views/:viewId/image`) reads the view and the model as their routes do, each with its own check, and then the images that the view shows, each a read of one call, and draws the view's scene on the notation as a standalone SVG document (`apps/app-api/src/models/view-image.ts`). The drawing is computation in the app-api, as the writing of an export is; the read smoke holds the image of every view of its models to the hard limit of 10 s of a read (development agreements §9). It is a download for any client of the app-api, asked for when the user wants the image: the web draws its own export in the browser and does not call it, and never while opening or navigating a view.

**The bound of the image** (issue #294, 2026-12-04). A view beyond it is not drawn: `422` `ViewTooLarge`, with the number that it passes.

| Bound | Number | Why |
| --- | --- | --- |
| diagram components of the view, objects and connections together | 10,000 (`MAX_IMAGE_COMPONENTS`) | the number that a copy takes at once (`MAX_SNAPSHOT_COMPONENTS`); checked from the view's read, before anything is drawn |
| images that the view shows | 1,000 (`MAX_IMAGE_IMAGES`) | each is one HealthyData call, two when the model lacks it; checked before any image is read |
| bytes of those images together, as the document holds them: an image counts once for every object that shows it | 16 MiB (`MAX_IMAGE_BYTES`) | they go into the document as base64, once per object that shows them, so at most 21.3 MiB of it; counted from the scene, before the document is written. The images as they are read, each once, are held to the same number, and no further image is read once it is passed |
| image reads at the same time | 12 (`CALLS_AT_ONCE`) | every image is a read of its own, with its own permits; one set of permits holds them together, as the calls of one read |

Measured through the route over HealthyData in memory, and the drawing by itself (`buildScene` and `sceneSvgDocument` on the view's read), on the development machine: the drawing of a view of 1,000 notes takes 40 ms and gives 0.5 MB of SVG, of 10,000 notes 0.3 to 0.4 s and 4.7 MB, of 20,000 notes 0.5 s and 9.5 MB; it grows with the components, so the bound holds the drawing to what 10,000 of them cost. Sixteen images of 2 MiB gave a document of 44.8 MB, which the bound on their bytes now holds to about half; a view of 200 images had 204 calls open at once, and has 12. The document holds an image once for every object that shows it, so the bytes are counted that way: counted once per image, as the first form of this bound did, one image of 2 MiB on 40 image objects passed as 2 MiB and gave a document of 106.7 MiB, and on 210 objects an answer of `500` once the document passed the largest string (measured by the review of pull request #356). Now one image of 1 MiB on 16 objects is drawn, a document of 22.4 MB of which 31 kB are the drawing of the Layered View of Archisurance around the images, and on 17 objects it is refused. So a view that shows one large image on many objects is refused where it was drawn before the bound; writing an image into the document once and referring to it would draw such a view, and would change the structure of the document for every client that reads it, which this decision does not do. The reads of a view at the bound are the view route's own, not the image's.

### Errors

| Reason | HTTP | When |
| --- | --- | --- |
| `ModelNotFound` | 404 | no model with this ID |
| `FolderNotFound` | 404 | no folder with this ID in the model |
| `ConceptNotFound` | 404 | no concept with this ID in the model |
| `ViewNotFound` | 404 | no view with this ID in the model |
| `ImageNotFound` | 404 | no image with this path in the model |
| `InvalidSearch` | 400 | a search without any criterion |
| `ViewTooLarge` | 422 | the image of a view: the view has more components, or shows more images or more bytes of them, an image counted for every object that shows it, than the image's bound (issue #294) |
| `ExportInvalid` | 422 | the export with `format=exchange`: the file fails the XSDs of the format, as an export from Archi then fails ("Error Exporting"); the answer lists the problems |
| `StoredModelInvalid` | 500 | stored triples that the mapping cannot read, such as a relationship whose end the store lacks |
| `MetamodelUnavailable` | 503 | the validation: the relationship rules installed in OneDB are not loaded |
| `StorageUnavailable` | 503 | HealthyData could not be read |

### Measurement

- **Server-Timing:** every read route reports `healthydata;dur=<ms>;desc="<n> calls"` and `total;dur=<ms>`. The duration is the time in which at least one HealthyData call was open, so that parallel calls do not count twice. Unit tests count the calls against the bounds of the route table.
- **Proof that reading writes nothing:** the read smoke takes a dataset fingerprint before and after its navigation group: the number of triples, the highest triple ID, and a SHA-256 of all triple IDs, paged through `GET /triples`. Stored triples are never changed in place, and new ones get higher IDs, so any write changes the fingerprint.

## Alternatives considered

- **Read the whole model per request and answer from the in-memory model.** This is simple, and Archisurance reads in 0.17 s, but a model of about 200,000 triples takes over 4 s per request, and the number of calls grows with the model. It is kept as the oracle of the tests.
- **A cache of models in the app-api**, invalidated by the model's last change. It is not correct while other writers exist, and costs memory per model. It can be reconsidered if a budget is not met.
- **A direct reference from every diagram component to its view** (`mdl:view`). It would make "Used in Views" a fixed two calls, but it changes the mapping and adds a triple per component, while the nesting depth of diagrams is small.
- **A generic count or dataset fingerprint in HealthyData.** It would make the read smoke cheaper, and let the app-api enforce the capacity budget for the whole dataset (ADR-0010). It is a HealthyData change that needs the user's approval, and paging through `GET /triples` suffices for now.

## Consequences

- A client addresses a concept, folder, or view always together with its model.
- Every bound in the route table is tested, and measured through `Server-Timing`, in the measurements of iteration 5.
- Some bounds depend on the shape of the data, not on the size of the model: subfolders, the nesting depth of views, and pages.
- The default names of tool classes are generated from the Archi sources, as `AGENTS.md` requires for derived assets.
- The images of a view are referenced by path, not included. Serving them belongs to the rendering iterations.
