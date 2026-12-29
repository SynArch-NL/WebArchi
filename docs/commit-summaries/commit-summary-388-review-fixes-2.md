# Commit summary: the second and third review of the comparison with Archi's images (#388)

Refs #388.

## Scope

The findings of the second review of pull request #669, which looked at what the first fixes changed, one P2 and three P3; and of the third, which looked at those fixes, five P3. All are fixed. No view is drawn otherwise by the product. One tolerance goes down, as the browser of the comparison now has a face that it lacked.

## The findings

1. **The font check passed a text in a face that the repository lacks, and a character that the face lacks** (P2). It now asks the browser for the face and not only for the family, and looks up every character in the table of the font's file, as the browser does not tell of a character without a glyph (`tests/gui/compare/fonts.ts`). It found two such texts in the reference models:
   - A connection label in Arial italic was drawn as the regular letters slanted. Its face, `LiberationSans-Italic.ttf`, is added. The view Connection appearance now has 347 differing pixels, and had 702.
   - The check mark in a note of the kitchen sink's Appearance view is in none of the fonts. The note beside it covers it in both images, but in Archi's its line lies about 2 pixels lower. It is listed by the name of the view, and that difference stays in the tolerance.

   A text in Segoe UI italic is drawn by Archi and by the browser as Selawik's regular letters slanted, as Selawik has no italic face; the list says so.
2. **The record of the images named the repository's Liberation without comparing it with the build's** (P3). The build now gives the faces that it drew in beside the images, and `pnpm make:archi-images` puts them in the place of the repository's (`facesToReplace` of `scripts/lib/archi-images.mjs`) and names those that changed. So a wrong file is put right by the command that the failing test advises, and a newer package brings its Liberation to both sides.
3. **Nothing held that a failing comparison writes its images where the workflow looks** (P3). The folder and the name of the artifact are in one module, `tests/gui/compare/kept.ts`, which the comparison, its message, and the test of the workflow take them from, and which writes the images; a unit test holds that it writes the three of a view that fails and none of another. The step runs only after a failed comparison and warns when it finds no image.
4. **Four sentences did not match the code** (P3): the place of the comparison in the job, the margin in the reviewed file (twice), and what `drawnScene` builds.

The third review, on the fixes above:

5. **A face that the package lacks stopped the command after it had replaced the images.** It looks at the faces first now, and then changes nothing.
6. **The reason for the listed check mark was not what the images show.** Corrected in the code, in `docs/testing.md`, and above.
7. **The remedy for a face that is not there left out the table that the check reads.** `docs/testing.md` names both steps.
8. **Every error of the font check ended with advice about the machine's fonts.** Only the one about another face does now.
9. **A no-break space ended the comparison for a text in Segoe UI,** although the browser takes the space of the face for it. It counts as a space.

## Archi sources

None is ported. Archi 5.12.1 drew the images again, as the recipe changed: none of the 38 changed.

## Tests

- **`archi-comparison.test.mjs`:** the face for the font and the style, the characters that a face lacks (one outside its table, one that the table names without a glyph, and one beyond the first 65,536), the one listed character for its view alone, and the images that are kept.
- **`archi-images.test.mjs`:** which faces the command takes over, and that it refuses a package that lacks one.
- **`ci-workflow.test.mjs`:** the step, by the module's folder and name.

Seven faults were tried, and each makes at least one test fail: every character counts as present, or one without a glyph does; the listed character passes in every view; the face is not compared; the images are kept of the views that pass; another folder; and a changed face that is not named.

The reader of the character tables was compared with fontconfig's for all six files and every character up to U+FFFF: the same, but for the control character U+000D, which fontconfig leaves out.

## Validation

- `pnpm compare:archi` passes with the new number, and `pnpm measure:archi` changed that one.
- `pnpm make:archi-images` was run with a wrong file in the place of the italic face, which it replaced, and with a file that the package does not have, where it stopped and changed nothing.
- `pnpm check` runs on the merged tree before the pull request is marked ready.
- The smoke suite and the GUI suite run in the pull request's CI. No Trilibre commit was tested here; its `main` is at `fd524bf`. The changed step of the workflow was not tried on a runner, as it runs only when the comparison fails.

## Known limitations and follow-up

- A text of the models in a face that the repository lacks now ends the comparison. `docs/testing.md` says what it needs.
