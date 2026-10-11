# Commit summary: iteration 8, label expressions of folders

## Scope

Workset 11 of iteration 8, part 2, on the branch `iteration08`. A folder's label expression gives the text of the concepts and views below it in the model tree, as Archi's model tree applies it. It applies in:

- the contents of a folder, which the tree also orders by it;
- the search, which shows the filtered tree;
- "Used in Views".

Part 1 (`commit-summary-iteration08-label-expressions.md`) ported the grammar and renders the labels of views.

## Archi sources

- **`com.archimatetool.editor/…/views/tree/TreeModelViewer.java`:**
  - `getAncestorFolderRenderText`: a concept or view below a folder with an expression shows it rendered, with its line breaks as spaces, at most 256 characters, unless it renders empty;
  - the comparator orders by that text;
  - the text replaces the whole tree text, also that of a relationship with its ends.
- **`ui/textrender/TextRenderer.getFormatExpressionFromAncestorFolder`:** the expression of the nearest folder above the object, also an empty one, which stops the search upwards. Ported in part 1.
- **`propertysections/UsedInViewsSection.java`:** the table of the views that use a concept shows the rendered text of a view's folder expression. It does so also when that text is empty or longer, with Archi's default preference `USE_LABEL_EXPRESSIONS_IN_ANALYSIS_TABLE`.
- **`utils/StringUtils.normaliseNewLineCharacters`:** line breaks as one space, now `normaliseLineBreaks` in core.

## Main changes

- **`packages/core/src/tree.ts`:** `normaliseLineBreaks`, which `treeLabel` uses too.
- **`apps/app-api/src/models/reader.ts`:**
  - `expressionsAmong`: a folder's expression from its features;
  - `ancestorExpressions`: the nearest expression for given folders, up one level at a time, two searches per level, and not above a folder that has one;
  - `folderRenderedTexts`: the text of concepts and views rendered with a folder's expression, reading what it names, as the labels of a view do: the properties of the objects and their folders, and the model;
  - **the folder route** reads its own features with its contents, and walks up only when it has no expression;
  - **the search** reads the features of all folders, which it reads anyway;
  - **"Used in Views"** walks up from the folders of the views;
  - **tree nodes** show the rendered text and are ordered by it; their `label` stays the label.
- **`docs/adr/0011-read-models-over-healthydata.md`:** the folder expressions, their calls, and their query plan.

### Tests

- **`apps/app-api/test/reader.test.ts`:**
  - a model whose folders have expressions, against the oracle (core's renderers on the whole model):
    - an expression of the business folder applies two levels down;
    - the contents are ordered by the rendered text;
    - a text that renders empty leaves the label;
    - `$mfolder`, `$parent` with a folder property, `$model`, and the specialization;
    - documentation with line breaks, cut at 256 characters;
    - a relationship's text without its ends;
    - a view with `${viewpoint}` and `$vfolder`;
    - the search;
    - "Used in Views".
  - The call bounds of a folder and of "Used in Views" grow by two per folder level.
- **`tests/integration/read-smoke.mjs`:**
  - the oracle renders the expressions of folders for the tree, the order of every folder, and the search;
  - it checks the labels of "Used in Views";
  - the call bounds of a folder and of "Used in Views" grow by two per folder level.

  The reference models have no folder expressions, so their texts stay as they were.
- **`docs/testing.md`:** the read smoke checks these texts.

## Deviations from Archi

None. The deviation of part 1 about relationships that a connection prefix names does not apply here: concepts and views in the tree are not connectable, so these prefixes render nothing for them, in Archi too.

## Validation

- **`pnpm check`:** passed with 1003 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules;
  - tests and performance.
- **Integration smoke:** 45/45 steps on the smoke stack, rebuilt with this code.
- **GUI tests:** 21/21 passed on that stack.
- **`pnpm compare:archi`:** not run. This changes no drawing, only the texts of the model tree.
- **The web fixtures:** unchanged. Archisurance has no folder expressions, and the contract is the same.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Every folder read** now costs two HealthyData calls per folder above it, also in a model without label expressions, to find out that there is none. A folder at the top costs nothing more.
