# Commit summary: every signed-in user may add a template from a file and download a template (#560)

Closes #560.

## Scope

The owner decided two questions about the templates on 2026-12-26:

- **Adding a template from a file:** every signed-in user, as it was already. No decision said so until now.
- **Downloading a template:** every signed-in user, where it was the template's owner only. The content of a template is open to every signed-in user already.

This workset records both and opens the download. Nothing else about the templates changes.

## Main changes

- `apps/app-api/src/routes/templates.ts`: `GET /api/templates/{templateId}/export` declares `{ template: 'reader' }`. The OpenAPI document follows. The generated client's code stays the same, as it holds no declarations.
- `apps/app-api/test/access-table.ts`: the route moves to the group of every signed-in user, with its reason. The row of `POST /api/templates/import` states its reason and no longer an open question.
- `apps/web/src/templates/TemplateManagerDialog.tsx`: Manage Templates, the one dialog of both shells, offers Download for every template of its list. Its fields and Remove still follow `access.owner`.
- `docs/end-user-authentication-plan.md`: the matrix of section 2.2, the changed contracts, the Template Manager, and decisions 5.3 and 5.16. The plan said that the manager also offers its edits to grant administrators; it offers them to the template's owner only, as the app-api does, and the plan now says so.
- ADR-0016 and a row in `docs/adr/README.md`.

## What else rested on the owner's right

- **Rename, describe, and delete** keep `{ template: 'owner' }`, also for a grant administrator without a grant.
- **A model that is no template** is kept from the route by the mark of a template, which the service asks before it writes the file. A model's ID answers `404 TemplateNotFound`, as an ID that is not stored does, and as the other reads of a template do.
- **A template of a deleted user** passes to the admin who deletes the user, as before, and is downloaded as before.
- **Without a session** the route answers `401`, as every route that is not public.

## Archi

Nothing ported. Archi has no users.

## Tests

- `apps/app-api/test/authorization.test.ts`: the download by each of the six signed-in roles; a file added by a user without any grant, who owns the template, while another user reads and downloads it and may not delete it; both refused without a session, with nothing stored; and the download of a template whose owner was deleted.
- `apps/app-api/test/template-mark.test.ts`: the download of another user's model, named as a template, answers `404`, with the download of a real template as its control.
- `apps/web/test/templates.test.tsx` and `apps/web/test/touchLibrary.test.tsx`: the button for a template of another user, beside a disabled Remove; and the file that it saves.
- The access matrix of the smoke suite takes who gets in from the table, so it now downloads the template as every signed-in role. It has five refusals fewer, 225, which `scripts/lib/access-matrix.test.mjs` counts.

Mutations:

- With the declaration of the owner, as before, four tests fail in three files of the app-api.
- With a public declaration, the test without a session fails.
- Without the check of the mark, four tests of `template-mark.test.ts` fail.
- With the button for the owner only, three tests of the web fail.

## Validation

- `pnpm check` passes: 6,621 unit and component tests (2 skipped) and the 32 of the performance suite. A first run, on a machine under heavy load, failed on the count of refusals above, which was not adjusted yet, and on two tests that this change does not touch (`layout.test.ts` and `reads-at-once.test.ts` of the app-api). Both passed alone and in the second run.
- The smoke suite on a fresh smoke stack with Trilibre `0c7ab0c` (`origin/main`): 173 of 173 steps, the access matrix among them with 225 refusals and 237 permitted calls.
- The GUI specs `templates` and `touch-shell-library`: 10 flows pass. They run as a template's owner; the download of another user's template is shown by the component tests and by the matrix.
- Not run: the other GUI specs, which run in the pull request's CI.

## Known limitations

None. Collections of templates per user are a question of #339. A template that is private to who added it is no open work: it was an option of #560 that the owner did not take.
