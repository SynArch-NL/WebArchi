# Commit summary: nothing can be changed in a panel until it is read again (#596)

Closes #596, with the lists, the pickers, and the dialogs that have since got [a pull request of their own](commit-summary-596-panel-keeps-content-two-pull-requests.md). The owner decided on 2026-12-28 what a user can do in a panel whose later read got no answer: the content and what is typed there stay, with the note, and nothing can be changed in that panel until it is read again. This holds for every place of the issue's scope, and for the comparable ones: the pickers of a view and of an element in the touch shell, Manage Templates, and the touch shell's Validator.

It builds on [the panel that keeps what it shows](commit-summary-596-panel-keeps-content.md), with [its review fixes](commit-summary-596-panel-keeps-content-review-fixes.md) and [their second round](commit-summary-596-panel-keeps-content-review-fixes-2.md).

## Scope

What waits in such a panel, how its controls know, and what becomes of a text that is typed as the read fails.

## Main changes

- **The note and the waiting are one.** `apps/web/src/KeptContent.tsx` tells the controls in a panel by a context (`useKept`) that something of it could not be read again. The fields, buttons, and choosers that the panels of a shell share follow it, so a panel says nothing to each of them. The lists, whose buttons are their own, go by the same reads.
- **A field is read-only**, and keeps the focus, the caret, the selection, and what is typed; its text can be copied. Every other control that edits is disabled, as are the entries of a menu, and a drag does not start or ends without a move. No control comes or goes, so nothing moves.
- **What is typed or chosen as the read fails** stays in its field, and nothing of it is sent while the panel waits. A field that still has the focus can be typed on after the next answer, and applies when the user goes on, at the version that it was typed on. What becomes of what the user left meanwhile, and of what is typed when the user goes to something else before the answer, is in [the review fixes](commit-summary-596-panel-keeps-content-read-only-review-fixes.md) (`apps/web/src/model/leaving.ts`).
- **An edit that was stored just before the read failed** shows with the next answer. Till then its field shows what was read, as the note says; it needs no rule of its own.
- **A dialog waits with its OK**, for its own reads and for those of the panel whose object it edits, and has the note once. It can always be cancelled.
- **The note** says "This may be out of date, and nothing can be changed here until it is read again: …".
- **The model's own sheet has the note too**, beside the message of #580 above the panels, which says nothing about changes. So the note always stands where nothing can be changed.
- What the rounds before had for a second edit in such a panel is gone: what a field shows of an own edit that is not read, the list of the controls that wait for that, and the limitations about own edits.
- [ADR-0016](../adr/0016-end-user-authentication-and-https.md) has the decision and what was not chosen; `docs/testing.md`, `docs/touch-shell-plan.md`, the index of decisions, and the earlier summaries of this issue follow.

No Archi source was ported.

## What waits in each place

| Place | Waits | Goes on |
|---|---|---|
| Properties: a concept, a folder, a view, a component, and the model, with every tab; the font, the image, and New Multiple... that they open | every field and chooser; New, New Multiple..., Remove, the sort, and the drag of a property; the OK of the dialogs | the tabs, the Markdown preview, Analysis, choosing an item in Colours, a link in a value, both managers |
| `FilteredTree.tsx` | New ▸, Cut, Paste, Delete, Duplicate, Rename, Generate View For..., by the menu and by the keys; a drag, also to a view | selecting, opening, also many views with its question, the filter, the entries about the whole model |
| `ValidatorPanel.tsx`, `ValidatorSheet.tsx` | New ID | Validate, the issues, the rules |
| `ObjectDetails.tsx`, `ViewDetails.tsx`, the Style tab, `PropertyList.tsx` | every field and chooser; New, New Multiple..., Sort by Name, and the menu of a property | the preview, the relations and the views, both managers |
| The actions above an object's details (`ObjectSheet.tsx`) | Add to Current View, Generate View For…, Move To…, Duplicate, Delete from Model, and the questions of the two that ask | Open View, closing |
| `Browse.tsx` | New, the drag handles, Move To… | going through the folders, a sheet, a view |
| `MoveTo.tsx` | the button that moves | going through the folders |
| `ModelSearch.tsx`, `HintsPanel.tsx`, Analysis | nothing edits there | everything |
| `ViewPicker.tsx` | New View | opening a view or its sheet |
| `AddPicker.tsx` | every element and type to add | the search, the layers |
| The library of both shells | New Empty Model, New Model From Template, Import, Delete with its question, Give Myself Access | opening, Export, Access... |
| The administration of both shells | New User, Edit, Set Password, End Sessions, Delete, Clean Up Grants, and their dialogs | Show deleted users, Identities |
| `AttemptsPanel.tsx` | Link with its dialog, New User from Attempt | |
| `IdentitiesDialog.tsx` | Unlink | |
| `AccessDialog.tsx` | the roles, Remove, Give | the search for a user |
| `PropertiesManager.tsx`, `SpecializationsManager.tsx` | the names, the types, New, Rename, Delete, the image, OK | |
| `ImageGalleryDialog.tsx` | OK, Open from File..., Delete | looking at the images, also of another model |
| `NewModelFromTemplateDialog.tsx` | Create, Open... | the gallery, Manage... |
| `TemplateManagerDialog.tsx` | the name and the description, Add Template..., Remove, OK | Download |

A panel goes by all of its reads: when only the relations of a concept get no answer, its fields wait too, as the note is about the whole panel. What is not the panel's own goes on: the view with its toolbar, Undo and Redo, the model tree (#580), and another panel that was read. A manager and Access... read for themselves, so they open from such a panel and go by their own reads.

A dialog that reads nothing for itself, such as New User or the font, goes on taking what is typed in it, and its OK waits.

## Tests

- `apps/web/test/keptWaits.test.tsx`, new, in place of `ownEditUnread.test.tsx`: every tab of the classic Properties and every sheet of the touch shell, each with the list of the controls that go on; whatever is pressed there sends nothing; and what has no control of its own, such as a double click below the properties, an image that is dropped, a drag that is under way, an open menu, and the keys of the filtered tree.
- `keptPlaces.test.tsx`: the same list for each list, picker, and dialog; ten dialogs that wait with the panel that opened them; and the open menus of the touch shell.
- `leaving.test.tsx`: each kind of field in both shells, whose text is dropped as the user goes on before the answer, and goes on after it.
- `keptContent.test.tsx`: a text that applies at the version that it was typed on, after an answer with someone else's change; and what a field shows after an own edit that is not read.
- GUI flows: `properties.spec.ts` and `touch-shell-sheet.spec.ts`, in which more keys change nothing and the field takes them again after the answer.
- Mutations: 165 one-line changes, which take out places where a control waits, one at a time, and parts of the rule. Each fails a test; those that passed at first got one. They were not every place: the review found five more that failed no test then, which [its fixes](commit-summary-596-panel-keeps-content-read-only-review-fixes.md) name.

## Validation

- `pnpm check` passes: 8,039 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties`, `touch-shell-sheet`, `formatting`, and `touch-shell-style`: 35 of 35 flows, on the desktop and the three touch projects.
- Looked at in Chromium with recorded answers: the Properties, in the light and the dark theme, with a field that kept its focus, its caret, and its text through more keys; New Multiple... and the question of the library; and the sheets and the folder view on a phone and a tablet. No control changed its place as the note came.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; a screen reader; and the comparison with Archi's images, as nothing is drawn in another way.
- After these runs only this summary changed.

## Known limitations and follow-up

- **A read of one panel that fails alone**, while the session and the open model are answered, is made again at the return to the window, after an edit or a change that concerns it, or when the panel is shown again, such as by another selection. Nothing can be changed there till then, and no button tries again.
- **A check box, a list, or a button that has the focus** as the read fails loses it, as it is disabled. A field keeps it.
- **An element that Add… was asked for** while the folders of the model were still being read is created when they come, also when the picker's own list could not be read again meanwhile.
