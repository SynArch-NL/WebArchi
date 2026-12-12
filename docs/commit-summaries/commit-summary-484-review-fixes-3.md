# Commit summary: the third review fixes of the bound of a label expression (#484)

## Scope

The fixes for the third review of the pull request of issue #484. After the refutation, one finding held, a P2, and this workset fixes it.

## Findings and what changed

- **The read budget of 128 million characters gave error labels to legitimate large reads (P2).** Each label costs about 21 characters of work per character of its text, so a view of 10,000 figures with `${name}\n${documentation}` and a documentation of 600 characters gave 215 labels the error text after 0.22 s, and a search of the model tree over 20,000 elements under a folder with `${name}: ${documentation}` and 300 characters gave 994 tree items the error text. The tree rendered each label up to 100,000 characters and showed 256 of them. ADR-0022 said that ordinary labels stay far below the budget, and named only a view's labels and a folder's objects among the reads that share one. Changed:
  - **The work counts matches and properties.** A match that a scan finds and a property that a label reads count as 128 characters each (`MATCH_WORK`, `PROPERTY_WORK`), as they cost about what a hundred characters of plain text do. Before, the review's chain counted a quarter of its time: its 200 labels within a budget of a billion characters took 4.3 s, and now 1.7 s, so a budget that lets large legitimate reads through still bounds the chain.
  - **An expansion scans with one regular expression.** Each expansion of a value scanned it with a copy of its renderer's expression (`matchAll`); now one expression per renderer's scan scans every source from where its expansion stopped. That took most of the chain's time.
  - **The read budget is a billion characters** (`LABEL_READ_WORK`), one to three seconds of work (corrected by the fourth review: a read that spends it with `${wordwrap:…}` takes 2.7 s; this said one to two seconds). Measured with one `labelBudget()` per read: 10,000 labels of a name and a documentation of 2,000 characters take 430 million (0.36 s, a margin of more than two); 20,000 tree labels with a documentation of 300 characters 140 million (0.34 s, a margin of seven); 10,000 labels of a name, its type, a property, and a documentation of 2,000 characters shown once under `${if:…}` 810 million (0.9 s, a margin of a quarter) (corrected by the fourth review: this said that they show the documentation three times; 10,000 labels that do spend the whole budget, and some 2,100 give the error text). The review's 200 labels of the chain take 1.7 s: some 35 render to the recursion error, the rest give the error text.
  - **The model tree's labels render with a shorter bound.** `LabelOptions.renderLength` sets how long a text may grow while it renders, below `LABEL_RENDER_LENGTH`, and a label's own work is bounded in proportion to it (`LABEL_WORK_PER_CHARACTER`, 320, which gives `LABEL_WORK` at the full length). The reader's `folderRenderedTexts`, which every read of the tree's labels uses, renders with `TREE_RENDER_LENGTH`, 4,096 characters, sixteen times the 256 that the tree shows: a tree label takes the work of some 86,000 characters at most, where it took that of 2 million, so one read holds some 11,500 tree labels at that bound.
  - **ADR-0022 choice 10** names every read that shares a budget (a view's labels in `viewLabels`: the view, the label preview of a component, and the image of a view; the tree's labels in `folderRenderedTexts`: the contents of a folder, the views of a concept, the label preview of a folder, and the search and find of the model tree), the measured margins in place of "far below it", the render bound of the tree, and the order in which labels meet the budget: a view's components in their order, the tree's in the order of the storage's answer, so that in a search they may fall anywhere in the tree.
  - The second review fixes' summary said that ordinary labels stay far below the budget; that statement is corrected there.

The choices, recorded in ADR-0022 choice 10:

- **Chosen:** counting matches and properties, with one scanner per renderer's scan, and a budget of a billion characters. **Not chosen:** a larger budget alone, counting characters only, as the chain's characters took four times the time of plain text, so a budget that lets 10,000 labels of 2,000 characters through let the chain's read take 4 to 8 s.
- **Chosen:** a render bound of 4,096 characters for the tree's labels. **Not chosen:** 256, what the tree shows, or 2,048, which would keep 20,000 tree labels at the bound within the budget: `${if:…}` around a documentation of some thousand characters would show as text in the tree.

Archi sources involved (no new port): `TextRenderer.renderWithExpression` and the renderers' `while (matcher.find()) text = text.replace(…)` in `com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/`, and `TreeModelViewer.getAncestorFolderRenderText`. Deviations from Archi added by this workset: in the model tree, `${if:…}` or `${wordwrap:…}` around a value of more than 4,096 characters shows as text, and the label preview of a folder shows at most 4,096 characters of the label.

## Validation

- `packages/core/test/label-expressions.test.ts` has three new tests:
  - a large legitimate read: 10,000 figures with a documentation of 2,000 characters give no error text and take less than half the budget; 20,000 tree labels with 300 characters at the tree's render length give none and take less than a sixth;
  - the chain's read: one label of the chain counts so much work that fewer than 40 of them spend the budget, and 200 of them more than spend it;
  - the render length: a label of 108 kB renders its first 4,096 characters with the mark, at less than 30 times that work; a short label renders as at the full length; the review's chain of 200 values, each bringing in the next and the last of 108 kB, takes more than 20 times less work at 4,096 than at the full length, within the bound of that length.
- Changed tests: the chain of 6,000 distinct matches counts its matches and properties and stays within `LABEL_WORK`; the doubling value within three times the render length; the read's shared work with as many labels as the budget holds and three more.
- `apps/app-api/test/reader.test.ts`: the shared-work test now has 600 objects of 108 kB of documentation: the view's labels show both the cut text and the error text, and the folder's 600 tree items and the search's 600 matches all show the first 256 characters, none the error text.
- Each mutation was run against the tests:

  | Mutation | Result |
  | --- | --- |
  | `LABEL_READ_WORK` back to four times `LABEL_WORK` | the large legitimate read test fails |
  | `MATCH_WORK` and `PROPERTY_WORK` at 0 | the chain's read test fails |
  | `LabelOptions.renderLength` ignored | the render length test fails |
  | No render length in the reader's `folderRenderedTexts` | the reader test fails |

- `pnpm check` passed: 5,687 unit tests with 2 skipped, and 32 performance tests.
- The integration smoke, with the read smoke that compares every label with the renderer of core, passed on a fresh smoke stack: 169/169 steps, HealthyData `main` `7befee5`. The GUI suite runs in the pull request's CI.

## Known limitations and follow-up

- A read of more than some 11,500 tree labels that each render 4,096 characters or more, such as a search over 20,000 elements whose documentation is that long, still gives error texts to the labels rendered last; so does a view whose labels take more than a billion characters together.
- Issue #499 and the backtracking of `${if:…}` and `${nvl:…}` on a run of `\:` stay as the earlier summaries say.
