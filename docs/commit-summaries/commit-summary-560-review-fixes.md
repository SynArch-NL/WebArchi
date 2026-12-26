# Commit summary: the review fixes of the templates for every user (#560)

Refs #560. The review of pull request #588 (head `305afddf`; correctness, security and tests, and documents) posted six findings, all P3. All six are fixed. The [second review](commit-summary-560-review-fixes-2.md) changed how the dialog behaves while a download runs.

## Findings

- **A download that fails.** The template manager named it "Error saving template", without the app-api's reason, kept the message after a later download that succeeded, and took more clicks while a download ran.
  - A refused download now reads "Error downloading" with the name of the template, and the reason that the app-api gives, as the other calls of the web name a refusal. The last failure goes when the next download starts.
  - While a download runs, the dialog says so and takes no second one.
  - The alert of the dialog holds the words of what failed, instead of putting "Error saving template: " before every failure. So a file that does not open reads "Error opening file: …" alone.
- **The name of the downloaded file** goes through `safeFileName`, as the app-api's own name and the other exports of the web do.
- **No test covered a refused download.** `apps/web/test/templates.test.tsx` does now: the reason, nothing saved, and the message gone with the next download; a download that runs; and the file name.
- **Decision 5.16 seemed to hold two rules against each other.** It now says what follows from adding a template from a file: a reader of a model can export it and share the content as a template. The owner accepted that in #560, as a reader could pass the content on in another way. ADR-0016 says it too.
- **Section 2.3 of the authentication plan** names the fourth route that writes the owner's grant with what it makes, `POST /api/templates/import`.
- **The first commit summary** said that private templates stay with #339. That issue asks about collections of templates per user only, and a private template was an option of #560 that the owner did not take. The statement is corrected there.

Both shells open the same template manager, so no other control has a copy of these fixes.

## Also in this commit

- **A template's mark is read before the model.** `readStored` of `apps/app-api/src/models/templates.ts` asks for the template's own triples first, in one call, and answers `404 TemplateNotFound` when they hold no mark. The download and a new model from a template share it.
  - `ModelStore.read` takes those triples as the first of the two reads of its check (`before`), so a template that is found costs no call more.
  - The mark that counts is still that of the state that was read: a template that is renamed or deleted between the calls is answered as it is after the write.
  - ADR-0011 names the bound of the download: 2 calls, plus one per page of the model's subjects.
- The template manager's own `fetch` is gone: the download goes through the one request function of `apps/web/src/templates/templatesApi.ts`. The list of `webarchi/fetch-in-one-module` has 6 entries, one fewer (#318).

## Archi

Nothing ported. Archi has no download of a template and no users, so the texts of the download are the web's own.

## Tests

- `apps/app-api/test/templates.test.ts`: the calls of an ID without a mark, one on both routes; the calls of a download; and a write between the calls, which renames the template or takes its mark.
- `apps/app-api/test/storage-failure.test.ts`: a failure of the storage behind the download of a template.
- `apps/web/test/templates.test.tsx`: as above, with the words of a file that does not open and of changes that are not saved.

Mutations that make them fail:

- the read without the first look at the mark; the mark taken from the first read only; the triples not passed on to the check;
- in the web: the status of the answer not looked at, the failure swallowed, no sign that a download runs, the last failure kept, and the name as it is.

## Validation

- `pnpm check` passes: 6,633 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `0c7ab0c` (`origin/main`): 173 of 173 steps, the access matrix among them with 225 refusals and 237 permitted calls. It ran in this round because the read of a template changed.
- The GUI specs `templates` and `touch-shell-library`: 10 flows pass. None of them downloads a template from the manager; the component tests show that.
- Not run: the other GUI specs. The smoke suite and all GUI specs run in the pull request's CI.

## Known limitations

None.
