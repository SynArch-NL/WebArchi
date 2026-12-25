# Commit summary: two tests that a busy machine fails wait for what they mean

Closes #565.

## Scope

Two tests failed now and then on a busy machine while the code was correct. The test of the search's pages in `apps/app-api/test/reader.test.ts` ran past its 5 s limit, and the Magic Connector test in `tests/gui/specs/connections.spec.ts` clicked before the web had read the relationship rules. Both now depend on what they check, and so do the other tests with the same dependence. Tests, their helpers, and one paragraph of `docs/testing.md` change; the code under test does not.

## Main changes

- **`apps/app-api/test/reader.test.ts`:**
  - "answers the matches after an offset, page by page…" read pages of three matches, and every page searches the whole model again: 48 pages for the 143 matches of Archisurance. The size of a page now follows from the number of matches, so that there are always five pages: four full ones, and a last one that is not full. The test makes 9 searches instead of 52 and checks the same things of every page, and now the number of matches of each page too.
- **`apps/app-api/vitest.config.ts`,** new: a test of the app-api has 30 s and a hook 60 s where it names no limit of its own, instead of the 5 s and 10 s of vitest. Many tests there take one or two seconds on a quiet machine, and other ones failed at 5 s in each of three busy runs ("Validation"); a limit per test had been added to a third of the files already. The limits that tests name themselves stay.
- **`tests/gui/support.ts`:** `rulesRead(page, viewId, concept)`, new, waits until the classic shell has the relationship rules. It takes the Magic Connector in hand and moves the pointer over a concept until the pointer, "not allowed" before, is a crosshair. The tool shows a crosshair by itself from when it is taken until the pointer moves over the view, so the helper first sees "not allowed" at a place without a figure. It puts the selection tool back in hand.
- **`tests/gui/touch.ts`:** `connectOffered(page)` and `rulesReadByTouch(page, onElement)`, new, for the touch shell: they wait until the menu of an element offers `Connect…`, in a menu that the flow has open, or in one that the helper opens and closes again.
- **The specs whose tests fail when the rules come late:**
  - every test of `connections.spec.ts` (the connection tools, a reconnect, an inversion) and of `arm.spec.ts`;
  - two tests of `acceptance.spec.ts`, four of `quick-edits.spec.ts`, and one each of `formatting.spec.ts` and `quick-add.spec.ts`;
  - `touch-shell-connect.spec.ts`, and one test each of `touch-shell-edits.spec.ts` and `touch-shell-picker.spec.ts`.
- **`docs/testing.md`:** the limit of the app-api's tests, and, under "GUI tests", which flows wait for the rules, and with what.

Looked at and left alone, as nothing in them needs the rules: the other tests of those files, `diagram-editing.spec.ts`, `redraw.spec.ts`, `clipboard.spec.ts`, `live-updates.spec.ts`, and the other flows that move figures or add elements outside an element's figure.

## Archi

Nothing ported.

## Validation

- **The pages of the search, under load.** Twelve runs of the old and the new test at once, on 16 processors at a load of 27 to 35: the old one went past its limit of 5 s in 7 of 12 (median 6.4 s, at most 9.3 s), the new one in none (median 1.3 s, at most 1.8 s). With the whole app-api suite three times at once, at a load of about 70, the old one failed 3 of 3 (11.9 to 13.9 s).
- **The test of the tree's places, under load:** at most 4.5 s in the twelve runs, and past 5 s in 2 of the 3 at a load of about 70. It keeps no limit of its own, as the new default covers it.
- **The new test of the pages fails on its regressions**, each made in the reader while the test ran: the offset ignored, a page one match short, a page that starts one match late, and every folder answered instead of those of the page.
- **The rules 10 s late.** Temporary copies of the changed specs, not committed, held back `/api/metamodel` for 10 s in every page. With the waits taken out, all 31 runs of the 23 tests that have one failed (four of them run in each of the three touch projects), each at the first result of a gesture that needs the rules. With the waits, all 31 passed.
- **The changed specs as they are**, on the same fresh smoke stack: 60 passed, 51 in parallel and 9 alone. Two were skipped, as before: a test of the mouse that runs on the PC with touch only.
- **The smoke suite:** 169 of 169 steps passed. Trilibre ran `origin/main` (`0c7ab0c`).
- **`pnpm check`,** with `main` merged in and with the limit of the app-api's tests: passed, with 5,839 unit tests (2 skipped) and 32 performance tests. Before that limit and that merge, two of three runs failed on one test each:
  - "with the local login off, refuses the password and the code for everyone but the first admin" of `apps/app-api/test/session-routes.test.ts`, at the default limit of 5 s, which is why the app-api has one of its own now; alone it takes 1.7 s;
  - "retries a failed first certificate after the delay, in the same process" of `scripts/lib/acme-sidecar.test.mjs`, at its limit of 30 s. That is the defect of the sidecar's stop that `main` has fixed since (#62, pull request #554).
- Not run: the rest of the GUI suite, which the pull request's CI runs.

## Known limitations and follow-up

- Two things that the web does when the rules come late are not part of this change, which leaves the code under test as it is:
  - in the touch shell, an element that was selected before the rules came shows no connect handle (`⊕`) when they come: it stayed away for the 80 s that a test went on waiting. By the code it comes when the selection changes, and another tap on the same element changes none;
  - in the classic shell, a menu opened before the rules came does not offer to invert the connection until it is opened again.
- Under the load of about 70, 35 other tests of the app-api failed too, nearly all at the default limit of 5 s. None of them searches the whole model again for every page or object, as the test of this issue did, and all of them passed in a single run of the suite at a load of 30 to 58, so they are left as they are. One of them is the test of `session-routes.test.ts` above, which also failed in a full check: that is work of its own.
