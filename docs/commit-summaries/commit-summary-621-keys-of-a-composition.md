# Commit summary: the keys of an input method do nothing to what is typed (#621)

Closes #621.

## Scope

With an input method, such as for Japanese or Chinese, or a dead key, Enter accepts what is being composed and Escape drops it. The browser tells the page of that key as well. A name edited in place was given up at the Escape, and the font dialog applied half a name at the Enter.

Now such a key ends or changes the composition alone, and the field goes on. This holds in both shells for every place where a user types: the fields edited in place, the cells, the fields of the Properties and of the touch shell's sheets, the search fields and pickers, and the dialogs. Tab and the arrows of an input method are left alone too.

## Main changes

- **One listener keeps the keys of an input method from every control** (`apps/web/src/compositionKeys.ts`), started by `apps/web/src/main.tsx`. It is on the document, in the capture phase, before the listeners of React and of the elements. So the places that answer Enter or Escape, about forty in 25 files, stay as they were.
- **It goes by the key code 229 alone,** which a browser gives a key that an input method took.
- **A search field keeps its text at such an Escape.** Chromium itself empties a field of the type `search` at any Escape in it, so there the listener prevents what the browser does.
- **`useModalDialog.ts` and `apps/web/src/touch/ObjectFields.tsx`** no longer test for a composition themselves.
- **The decision** is a row in `docs/adr/README.md`, and `docs/testing.md` names the tests.

## Choices

The owner chose the one listener on 2026-12-29, issue #621, over the two alternatives below: a shared test at each place, as the issue proposed, and a listener that goes by `isComposing` as well.

- **One listener before all controls.** Not chosen: a shared test of the two keys at each place, with a lint rule that refuses `event.key` of Enter and Escape elsewhere. It changes 25 files and asks every new place to use it, and it does not reach React Aria's search field and sheets, which go by `isComposing` alone.
- **No lint rule,** as a place that tests `event.key` by itself never gets such a key. The header of `compositionKeys.ts` says so.
- **The key code alone, not `isComposing` as well,** which the dialogs took since #595. A key can come while something is composed and not be the input method's: Chromium then submits the form and cancels the dialog, as at any other Enter and Escape, and it does neither at a key with the code 229. A phone's keyboard can compose every word that is typed, so Done could be such a key, and it has to apply the name.

## The comparable places

- **React Aria** (`react-aria` 3.53.1, with `react-aria-components` 1.22.1): its search field (Enter searches, Escape empties) and its sheets (Escape closes) leave a key alone while `isComposing` is true. They took the key of a browser that ends the composition first. The library is not changed; the listener comes before it. The web uses no combo box of React Aria, and its menus and lists have no text field.
- **The forms that submit at Enter** (the login, the own password, the users, and Find/Replace) and **a dialog's `cancel`** are the browser's own. Chromium does neither at a key with the code 229.
- **The other libraries:** the key listeners of the model tree (`@headless-tree/core`) and of the dock (`dockview-react`) come after this one too, also the one that closes the dock's own menus at Escape.
- **Listeners that still hear the key:** ARM's question, which follows the Ctrl key, the picker that adds to a view, which remembers whether the user typed, and a field that takes the focus as it shows, which stops doing so at the first key.

## Archi

No Archi code was ported, and nothing deviates from it: its text fields are the platform's, which leaves such a key to the input method.

## Tests

- `apps/web/test/compositionKeys.test.tsx` (new, 26 tests): thirteen places, one of each kind and of both shells, with each key that does something there. The key is sent as the browsers do, within the composition and just after its end, and then without an input method, which does something. Of these 25 tests, 24 fail on the code before; the Escape of the font dialog was right since #595. The last one holds that Done applies while a word is composed.
- Mutations: without the listener all 25 fail, as they do with the listener in the bubble phase. With `isComposing` as well, the test of Done fails; with `isComposing` alone, all 26 do. Without the rule for a search field, its Escape fails.
- `tests/gui/specs/editing.spec.ts` has a browser compose a letter in a rename and in the search of the model tree, with the page as `main.tsx` starts it. It was not run on the page without the listener.
- `apps/web/test/setup.ts` starts the listener for every test. Three tests that imitated such a key by `isComposing` alone now give it its key code (`modalDialog.test.tsx`, `templates.test.tsx`, `leaving.test.tsx`).

## Validation

- `pnpm check`: green: 447 test files with 8,397 tests passed and 2 skipped, and the 7 timed files with 32 tests. The run before it had passed the same tests, and ended with an error outside them, from the teardown of `answeredAgain.test.tsx`: a timer that connects to the event stream again ran after the test had taken its fake stream away. That file passes alone, and nothing of it is changed here.
- On a fresh smoke stack with Trilibre `c20816e`: `pnpm smoke:integration` with 174 of 174 steps, and the GUI flows of `editing.spec.ts` and `diagram-editing.spec.ts` with 20 of 20 tests, the new one among them.
- Not run: the rest of the GUI suite, which CI runs. No other flow sends such a key, and every other key reaches the page as before. WebKit was not run either.

## Known limitations and follow-up

- Nothing was tried with a real input method, a Mac, or a phone. What the browsers send is from the UI Events standard and WebKit's bug 165004, and what Chromium does with it was tried with a composition made through its developer tools.
