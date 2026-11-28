# 0011. Read models over HealthyData

- Status: Accepted
- Date: 2026-10-10
- Decides: the routes and the query plans of the read models of iteration 5 ([development-plan.md](../development-plan.md), iteration 5), within the development agreements §2 (bounded and measured HealthyData calls) and §9 (reading writes nothing)
- Builds on: [ADR-0007](0007-rdf-mapping-of-models.md) (the RDF mapping of models), [ADR-0010](0010-models-per-dataset.md) (several models per dataset)

## Context

Iteration 5 gives a client what it needs to browse a stored model: the model library, the model tree, a concept with its relations and the views that use it, the content of a view, and the search of the model tree. The models are stored as triples in HealthyData (ADR-0007), several models per dataset (ADR-0010).

What applies:

- **The agreements:**
  - GET routes have no side effects and do no heavy computation (`AGENTS.md`);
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
| `GET /api/models` | the model library (exists since iteration 4) | 1, plus pages |
| `GET /api/models/:modelId` | the model: name, purpose, provenance, properties, metadata, and profiles (specializations) | 2, plus pages |
| `GET /api/models/:modelId/tree` | the top-level folders, in model order | 1, plus one per folder |
| `GET /api/models/:modelId/tree/:folderId` | one folder and its contents, sorted as Archi's model tree, with the text of a folder's label expression (since iteration 8) | 5, plus one per subfolder, plus two per folder above it, plus chunks; with a label expression, up to 3 more |
| `GET /api/models/:modelId/concepts/:conceptId` | a concept: name, documentation, properties, specializations, and for a relationship its ends and attributes | 3 |
| `GET /api/models/:modelId/concepts/:conceptId/relations` | "Model Relations": the relationships with the concept as source or target, and whether a view shows each (since iteration 7) | 4 |
| `GET /api/models/:modelId/concepts/:conceptId/views` | "Used in Views": the views with a component that references the concept, with the text of their folders' label expressions (since iteration 8) | 3, plus one per nesting level of those components, plus two per level of the folders of those views; with a label expression, up to 4 more |
| `GET /api/models/:modelId/views/:viewId` | the whole content of a view in one response, ready to render, with the concepts it references, the images of their specializations, and the rendered label of every component with a label expression (both since iteration 8) | 4, plus one per further level of contained resources; with label expressions, up to 8 more, plus chunks |
| `GET /api/models/:modelId/image?path=` | the bytes of one image of the model (ADR-0007), for the figures that show it, with its media type from its bytes; cached by the browser, as the bytes at a path never change (added in iteration 8) | 1; 2 when the image is missing |
| `GET /api/models/:modelId/search` | the search of the model tree | one per class group, plus pages, plus the profiles, the properties (with property criteria), the ends of relationships outside the result, the use of the matches in views, and the features of the folders (since iteration 8), in chunks; with a folder's label expression, up to 3 more |
| `GET /api/models/:modelId/find` | the find of Find/Replace in the model tree: the matches of a name in the order of the tree, with their folders, and the next one after an object (added in iteration 14) | the reads of the search without its criteria: 1, plus one per class group, plus the profiles, plus pages, plus the features of the folders in chunks; with a folder's label expression, up to 3 more |
| `POST /api/models/:modelId/views/:viewId/snapshot` | the snapshot of a copy: the selected components of a view with their nested ones and connections, the concepts they show in full, and their specializations; a paste into another model reads the images itself (added in iteration 14) | the reads of the view, plus one for what the concepts hold, in chunks |
| `GET /api/models/:modelId/tree-path/:objectId` | the folders above a folder, concept, or view, to show it in the model tree (added in iteration 7) | 1, plus one per folder level |
| `GET /api/models/:modelId/property-keys` | the keys of the user properties, for the search filter (added in iteration 7) | 1, plus pages |
| `GET /api/models/:modelId/property-values?key=` | the values used with a property key, which the properties table offers when a value is edited (added in iteration 10) | 1, plus pages |
| `GET /api/models/:modelId/versions?ids=` | the versions of up to 100 folders, concepts, and views, for an edit of a selection in the model tree, whose nodes carry no version (ADR-0014; added in iteration 10), each with its name from the same read, for an edit that derives a new name from it, as a replace does (since iteration 14) | 2, plus pages |
| `GET /api/models/:modelId/validation?checks=` | the issues of Archi's Validator in the whole model, of the asked checks, with the model's last change (added in iteration 16; below) | 2, plus one per page of the model's subjects; the read is repeated once when the model's own triples changed in between |

"Plus pages" counts the extra pages of a result above 1000 subjects (above 100 until 2026-10-11). "Plus chunks" counts the extra searches of a large set of objects: a set is searched in chunks of 200, in parallel, because HealthyData pages one search one page at a time (measured in iteration 5, [measurements/iteration05-reads.md](../measurements/iteration05-reads.md)). At most 12 HealthyData calls of one read run at the same time: every read has its own permits, which all its calls share. A route needs one more call when a lookup finds nothing, to tell a missing model from a missing concept, folder, or view. Every route but the image makes 2 more calls for the check of a read against the model's last change (below, since iteration 9), and repeats its calls once, with one more check, when a write came in between.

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

A request that names that `ETag` in `If-None-Match` (compared weakly, as nginx makes the `ETag` of an answer it compresses weak) is answered `304` after one call: the check of consistency's first read of the model's own triples. An answer in full therefore costs no call more. When a write came in between and the read was repeated, the `ETag` is of the state that the repeated read settled on, and none is answered when it settled on none. `If-None-Match: *` names any answer there is: the read goes on, and answers `304` once it has found one, or its error when there is none. An error answers no `ETag`. A changed grant or level changes the `access`, and so the `ETag` (ADR-0016). A release or a restart of the app-api changes it too, so an answer in another form is never taken for an unchanged one. The browser asks again with the `ETag` by itself, after the freshness of a read and on a return to the window.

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

Regular expressions are deferred, a deviation from Archi: a pattern from a request, evaluated in the app-api, can take exponential time, and JavaScript cannot interrupt a running match.

### The validation reads the whole model, on demand

The validation (iteration 16) needs the whole model: an unused element is one that no view shows, and a duplicate one that another element of its class shares the name of. It reads the model as the export does, in one search of all the model's subjects between two reads of the model's own triples (`ModelStore.read`), maps it back, and runs the checks of `core` with the relationship rules installed in OneDB. It is the one read route that reads a whole model, which the alternatives below reject for navigation; the validation is not navigation: a client asks for it when the user validates, as Archi validates on "Validate Model", and never while opening or browsing a model. Its budget is the export's: within 1 s for a model of Archisurance size, and within the hard limit of 10 s at the capacity budget (development agreements §9); the checks take at most 2 s on the large model.

### The export writes other formats from the same read

The export (`GET /api/models/:modelId/export`) reads a whole model in the same way, and since iteration 17 writes it in the format asked: the `.archimate` file that Archi saves (the default), or, with `format=exchange`, the Open Group Exchange Format 3.1 as Archi's exporter writes it, validated against the format's XSDs before it is answered unless `validate=false`, or, with `format=csv`, Archi's three CSV files in one zip. The format changes nothing of the read: the same calls, the same check of the model's own triples, and the export's budget. The writing and the validation are computation in the app-api, measured with the read ([measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md)).

### Errors

| Reason | HTTP | When |
| --- | --- | --- |
| `ModelNotFound` | 404 | no model with this ID |
| `FolderNotFound` | 404 | no folder with this ID in the model |
| `ConceptNotFound` | 404 | no concept with this ID in the model |
| `ViewNotFound` | 404 | no view with this ID in the model |
| `ImageNotFound` | 404 | no image with this path in the model |
| `InvalidSearch` | 400 | a search without any criterion |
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
