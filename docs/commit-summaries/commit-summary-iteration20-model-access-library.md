# Commit summary: iteration 20, workset 8a, the GUI slice `model-access` in the library

## Scope

Workset 8a of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's section 2.6, the slice `model-access`, its library half), on branch `iteration20`, the eighth workset of pull request B, on the grants of worksets 6a and 6b and the session of workset 7: the library shows each model's role and offers what the role allows; a grant administrator sees the models they hold no grant on greyed, with "Access..." and "Give Myself Access"; the "Access..." dialog lists the grants, changes and takes roles, keeps the last owner, and gives a user found in the directory a role; the Template Manager offers changes and removal to a template's owner only (corrected by the review of pull request B: first written as the owner or a grant administrator, which the API does not allow). The web decides nothing: everything it shows and hides comes from `access` on the models and the templates and from the app-api's answers (AGENTS.md).

## The slice (development agreements §11)

1. **Screen intent.** The library of a signed-in user: the models they may open, with their role, and the actions their role allows; for an owner and a grant administrator, who may reach the model (decision 5.11). Deliberately not here: the roles in the workbench and losing access while a model is open (workset 8b), the administration of users (workset 9). Archi has no counterpart: Archi opens files; the texts are the web's own.
2. **Information architecture.** A column "Access" with Owner, Editor, Reader, or "No access"; a row without a grant greyed, its name no link; the dialog with the grants (user, role, since) and a search over the directory below; the states: loading, failed, nobody has access, no user matches.
3. **Contract matrix.** `GET /api/models` with `access` (workset 6a); `GET /api/models/:modelId/access`, `PUT` and `DELETE /api/models/:modelId/access/:userId` with `400 LastOwner`; `GET /api/users?query=` (every signed-in user); `GET /api/templates` with `access` per template. Nothing new.
4. **App-api slice.** None needed.
5. **Mock/fixture slice.** `apps/web/test/fixtures/access.ts` (the grants on the demo model and the directory, typed by the client) and the fixture server's handlers: the grants, a role given or changed (the admin kept as the last owner), one taken away, the directory filtered by the query.
6. **GUI slice.** `apps/web/src/access/accessApi.ts`, `AccessDialog.tsx`, `Access.module.css`; the library's rows; the Template Manager's gating.
7. **Validation:** below.

## Refinement of this workset

- **"Give Myself Access" gives `reader`,** the least role, visibly (decision 5.11): a grant administrator who needs more raises it in the dialog, a second, deliberate step; the web never takes `owner` on someone's behalf by one click.
- **The grants' query lives under the model's key** (`['models', id, 'access']`), so a deleted model takes it along with the model's other queries; a changed grant reads the grants, the model's `access`, and the list again (`readAgain`), so a self-grant shows in the row at once.
- **A user who already holds a grant is not offered by the search,** so the dialog gives a role or changes one, never both for one user; the directory is asked as the search is typed (`GET /api/users?query=`), with nothing typed asking nothing.
- **The dialog shows the app-api's refusal as it says it** (`400 LastOwner`: "The model keeps its last owner; give another user owner first"), as the plan asks, rather than a text of its own.
- **The Template Manager keeps its copy-on-OK flow;** a template the user may not change shows its name and description read-only, no Remove and no Download, and the note "Only the owner of a template may change or remove it." (the review of pull request B aligned the gate and the note with the API's owner rule); "Add Template..." stays for everyone (decision 5.3), and the added template is the adder's.
- **"Save As Template..." in the model tree's menu is gated in workset 8b** with the workbench's `canEdit`, where the tree's menu lives; the app-api refuses it already (`{ model: 'owner', from: 'body.modelId' }`).

## Changes

- New `apps/web/src/access/accessApi.ts` (`grantsQuery`, `useGrants`, `directoryQuery`, `useDirectory`, `useGiveAccess`, `useTakeAccess`), `AccessDialog.tsx`, `Access.module.css`.
- `apps/web/src/library/ModelLibrary.tsx` and `ModelLibrary.module.css`: the "Access" column, the actions by role, the greyed row, "Access..." and "Give Myself Access" with its failure text, the dialog. `apps/web/src/templates/TemplateManagerDialog.tsx`: `manage` per row, the read-only fields, the note.
- `packages/texts/src/en.ts`: `library.columns.access`, `library.role.*`, `library.access*`, `library.giveMyself*`, `access.*`, `templates.manager.notYours`. `packages/app-api-client/src/index.ts`: `AccessList`, `GrantRecord`, `GrantRole`, `Directory`, `DirectoryEntry`.
- Tests: new `apps/web/test/access.test.tsx` (four tests: the role per model and the actions by it; "Give Myself Access" as a visible `reader` grant; the dialog's grants, a changed role, a removal, and the last owner kept; a user found and given the role chosen, a granted user not offered again), the fixture `test/fixtures/access.ts`, the handlers; `test/templates.test.tsx` (the manager's gating). New `tests/gui/specs/access.spec.ts` (two flows: the dialog with a made user, the last owner kept; a model of another user without a grant and "Give Myself Access").
- Documentation: `docs/testing.md` (the GUI tests).

## Archi sources

None: Archi has no users or grants.

## Validation

- `pnpm typecheck`, `eslint` on `apps/web` and `tests/gui`, `pnpm format:check`: clean. `vitest run apps/web` on 2026-10-31: pass, the four access tests and the manager's gating included.
- The stack run of worksets 7, 8a, and 8b on 2026-10-31 (HealthyData `main` `7a96e79`, the smoke stack rebuilt from this tree): 135 of 135 smoke steps; the GUI tests are recorded in the commit summary of workset 8b, committed together with this one, as the library half and the workbench half of the slice share `ModelLibrary.tsx` and the texts.

## Known limitations and follow-up

- The workbench knows nothing of the roles yet (workset 8b: read-only for readers, losing access while open, "Save As Template..." for owners).
- The grant's "since" shows the date only; who gave the grant is kept by the app-api and not shown.
- The directory search is as typed, without a delay; a large directory would ask once per keystroke.
