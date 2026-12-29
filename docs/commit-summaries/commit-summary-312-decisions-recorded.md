# Commit summary: the decisions that the code depends on are recorded (#312)

Closes #312.

## Scope

The quality review found ten choices that the code depends on and that no record of a decision held. The owner decided on 2026-12-29: others may build on the API of the app-api, without any guarantee (item 1), and the other nine are recorded as they work now. This records them. Each was first looked up in the code of today, as several had changed since the review.

No behaviour changes. In the code only comments change, and the description in the OpenAPI document.

## Where each is recorded

| Item | What the code does now | Where |
| --- | --- | --- |
| 1. The API for other clients | Without any guarantee; the bearer session and the CORS setting stay as they are | ADR-0016, "A client that is not of this repository"; the description in the OpenAPI document; the index |
| 2. The view without a schema | Still so; #314 is the work | The index |
| 3. Dependencies | `re2js` was recorded already (technology choices §5, ADR-0011), and in part `d3-selection` (ADR-0012), `openid-client`, and `jsdom` beside `happy-dom` (both in a plan). The others were not | Technology choices §3 to §6 |
| 4. Versions without an owner of their update | Updated by hand, reported by nothing; #319 and #92 are the work | Technology choices §7; the index |
| 5. Licences of what is passed on | ADR-0023 settled how the licences fit. What the bundle and the images hold of them was not recorded | ADR-0023, Consequences |
| 6. The preview on the local network and behind a proxy | As in the development agreements §10 | The index |
| 7. A formula in a CSV export | As in the issue. The import does not take the mark away | The index |
| 8. `restore` from a client | Settled by #386 for all but `addImage` | ADR-0014, one point more; the index |
| 9. The capacity budget | Wider than in the issue since #358, #446, #470, and #488: it bounds every whole model that comes in, and no edit | The index |
| 10. Values that draw2d and GEF have too | Five places have an image of Archi's that shows the value; for four the source was not recorded | A comment at each value; archi-analysis §4.13; the index |

## The values of item 10

No Archi source is ported here. How the values were first found is written nowhere, so each comment says only what can be shown. The values were measured in Archi's own images for it:

- **The fan** (`FAN_SEPARATION`, 10): in the image of the fan router's model, the lines of a fan lie as far apart as 10 gives, and not as 9 or 11 does.
- **The grey of what a viewpoint does not allow** (`GHOSTED_LINE` and the text of `ghost`, `#a0a0a0`): exactly so in the image that Archi 5.5 drew on Windows, which is in the history. The one that Archi 5.12.1 drew on Linux has `#acacab` for the line.
- **The grey of its icon** (`#c0c0c0`): in both images.
- **The label at an end of a connection** (14 and 4): in both images of the formatting model's connections.
- **The triangle of a connection's end** (7 by 3): in both images of the viewpoint view.
- **Not recorded, and in no image:** the clearance of a Manhattan route (10), how close an edge comes to a guide (5), how close a bendpoint comes to the line of its neighbours (7), and the size of a handle (6). The header of `manhattan.ts` said that the image of the Manhattan view shows the clearance; no view with an image has such a route, and the header and the notices say so now.

## Choices

Chosen in the pull request, within the issue:

- **One place for the words, and a short row that leads there.** Items 3 and 5 have no row of their own: the index names the technology choices ("Language and tools") and ADR-0023 already.
- **The table of versions names no version of a tool that is fixed,** only the file that has it, so that an update changes one place.
- **Where no reason was written down, the record says so** (`@tanstack/react-virtual`, `markdown-it-ins`, `jose`, `happy-dom` before `jsdom`), and gives none afterwards.

## Validation

- `pnpm check` passes: 9,016 unit and component tests (2 skipped), and the 32 of the performance suite, with `pnpm generate:check` (the contract and its client, generated again for the new description), `pnpm docs:check`, the types, the lint, and the frozen drawings, which do not change.
- What the table says of the CSV marks was tried: a value written with each setting was read back by the reader of the import. What it says of the web's bundle was read from a build of the web.
- No smoke run, so no Trilibre commit was used for testing: no route, answer, or drawing changes, and no smoke test reads the description of the OpenAPI document.
- The images of Archi were measured by hand, with a script that is not kept.

## Follow-up

- #666: the licence texts and notices of the packages in the web's bundle go with it, and the images hold `LICENSE` and the notices (ADR-0023, Consequences).
- #314, #319, #92, #225, and #105 hold the other work.
