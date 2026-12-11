# Commit summary: a view with the ID `..` or `.` opens without breaking the view editor (#489)

## Scope

An imported model can hold an object with the ID `..` or `.`. The Validator names it and repairs it (#459), but the web still asked for such an object by its address. The URL standard reads the path segments `.` and `..` as steps in the path, also when they are percent-encoded (`%2E`, `%2E%2E`). So the request for view `..` became the request for the model, and the view editor of the classic shell failed on the model's answer (`TypeError`). The request for view `.` became the one for `/views/`.

This workset makes the web and the generated client never send such a request, and makes both shells say why such a view cannot be read, naming the Validator's repair. The repair itself is #459's and is not changed.

## What the app-api can receive

- The router of the app-api (Fastify) takes `..` and `.` as a parameter, also as `%2E%2E` and `%2E`, but only from a client that writes the request line itself. Tried with a raw HTTP request.
- Every client that builds its request from a URL resolves the segments before sending: Chromium (`fetch` and `new Request`, tried through Playwright: `/views/..` and `/views/%2E%2E` reached the network as `/api/models/m/`, `/views/.` and `/views/%2e` as `/api/models/m/views/`), `fetch` in Node.js, Fastify's own `inject`, and the generated client.
- So the web cannot address such an object, and asks for none (ADR-0007, choice 11).

## Changes

- `packages/app-api-client/src/path-segments.ts` (new): `isDotSegment`; `UnaddressableIdError`, which names the parameter, the ID, and the repair; `pathSegment`, which encodes an ID for a path the way the generated client does and refuses `.` and `..`; and `refuseDotSegments`, a `requestValidator` of the generated client. With it, a call with `.` or `..` as a parameter of its path rejects before the request is built, and nothing is sent.
- `packages/app-api-client/src/index.ts`: `createAppApi` installs the refusal, and the package exports `isDotSegment`, `pathSegment`, and `UnaddressableIdError`.
- `apps/web/src/workbench/views/ViewEditor.tsx` and `apps/web/src/touch/TouchView.tsx`: a view whose ID no address names (`addressable` of #459: `.` or `..`, half a character, more than 200 characters) shows `views.unaddressable` and `touch.view.unaddressable` when its read fails. The text: "The view cannot be read: no address can name its ID. New ID in the Validator gives the view an ID that one can." Other failures keep their message.
- `packages/texts/src/en.ts`: the two texts.
- The addresses that the web builds itself take their model or template ID through `pathSegment`: `imageUrl` and `exportUrl` (`apps/web/src/api/queries.ts`), `csvExportUrl`, `exchangeExportUrl`, the event stream of `followModel` (`apps/web/src/api/modelEvents.ts`), and `thumbnailUrl`, `templateExportUrl`, `updateTemplate`, and `deleteTemplate` (`apps/web/src/templates/templatesApi.ts`). The app-api never gives a model or a template such an ID, so this refuses what cannot occur, rather than sending a request that names another resource.
- `apps/web/src/routing.ts`: a route with the model ID `.` or `..` shows the library, as a broken escape does (#328). A view ID `.` or `..` stays in the route. The fragment of an address is not resolved, so the touch shell opens such a view and says why it cannot be read.
- `docs/adr/0007-rdf-mapping-of-models.md`: choice 11, "The web and an ID that no address names".

## Comparable paths checked

- **Every operation of the generated client with a path parameter** (all 36 paths of the contract: models, access, concepts, relations, the views of a concept, tree, tree path, folders, label previews, views, the image and snapshot of a view, templates, users, identities): one refusal in the client covers them. The web's readers of them now fail with the client's message instead of reading another resource. These are the properties panel's sheets of a view, a concept, a folder, and a component; the touch shell's object sheet and view details; the Validator's reveal of a view in both shells; `owners.ts`; the label previews; Copy and Paste's snapshot; and the tree's folders and tree path.
- **The addresses that the web builds itself:** listed above.
- **Both shells' ways to a view:** the model tree, a tab kept in the classic shell's layout, a link, and the touch shell's route. All of them go through `ViewEditor` or `TouchView`.
- **The HealthyData client:** its path parameters are HealthyData's own value-list and triple IDs, never an Archi ID, so nothing changes there.
- Not changed: the app-api's routes, which the issue leaves as they are. A client that writes the request line itself can still reach them with such an ID.

## Tests

- `apps/web/test/dotIds.test.tsx` (new):
  - Views `..` and `.` are opened from the classic model tree and from the touch shell's route. Neither crashes, each shows the message, and another view still opens beside it.
  - A stub of `Request` records the addresses that the web built before the URL standard resolved them. The test fails when one has a segment `.` or `..`, also percent-encoded, and when a request for a view reached the network.
  - The properties of an element `..` and a folder `.` show the client's refusal.
  - The addresses that the web builds itself refuse such a model or template ID.
- `packages/app-api-client/test/client.test.ts`: a call with `..` or `.` as `viewId` (a read and the snapshot) or as `modelId` rejects with `UnaddressableIdError` and sends nothing. `...` and `.a` are sent as before. `pathSegment` and `isDotSegment` are tested on their own.
- `apps/web/test/workbench.test.tsx`: `routeOf` shows the library for a model ID `..` or `%2E`, and a view ID `..` or `.` makes the round trip through `hrefOf`.
- `tests/gui/specs/validator.spec.ts`: on the smoke stack, the empty view gets the ID `..` (a `changeId` that restores). The test then opens it by a link, sees the message, repairs it with `New ID` in the Validator, and sees the tab follow and draw the view. The model's export then passes the checker.
- Mutations, each making the tests fail:
  - Without `refuseDotSegments` in `createAppApi`, the four view tests of `dotIds.test.tsx` fail (`TypeError: Cannot read properties of undefined (reading 'name')` for `..`, the `/views/` request for `.`), and so does the client's test.
  - Without the new text in the two editors, the four view tests fail on the message.
  - With `encodeURIComponent` in `exportUrl` again, the test of the web's own addresses fails.

## Validation

- Targeted: `apps/web/test/dotIds.test.tsx` (6), `apps/web/test/workbench.test.tsx`, and `packages/app-api-client/test/client.test.ts` (12) passed.
- `pnpm check` passed: 5,671 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- Smoke stack with HealthyData `7befee5` (`origin/main`): `pnpm smoke:integration` passed, and the GUI spec `validator.spec.ts` passed, with the new test of this workset.

## Known limitations and follow-up

- A view whose ID is too long (more than 200 characters) or holds half a character is still asked for. The app-api refuses it (`400`, or `414` beyond 400 code units), and both shells now show the same message naming the repair. The client refuses only `.` and `..`, the IDs whose request would name another resource.
- (Corrected by the review fixes, `commit-summary-489-review-fixes.md`: the readers now show a text of the catalogue for the client's refusal, so this limitation no longer holds.) The properties panel and the other readers showed the client's English message (`UnaddressableIdError`) after their own "could not be read".
