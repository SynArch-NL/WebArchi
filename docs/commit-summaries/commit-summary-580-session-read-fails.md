# Commit summary: a signed-in user keeps the screens when the session cannot be read for a moment (#580)

Closes #580.

## Scope

The web reads the session again when the user returns to the window. When that read failed, the gate of the session put a message in place of the workbench or the touch shell, and what was typed in a field or an open dialog was gone. This workset keeps the screens of a user who is known already, in both shells, and tells the user that the app-api does not answer.

## Main changes

- `apps/web/src/session/SessionGate.tsx`: only a failed read on a page that knows nothing of its session shows the message in place of the screens. After any later failure (a `503`, a `429`, no connection, a proxy's page) the page keeps what it shows: the screens, the required change of the password, or the sign-in screen, each with what was typed. A `401` still shows the sign-in screen, and another user's session still builds the screens anew.
- The same file shows a message over the screens of a signed-in user while the session cannot be read, with the error or that the browser is offline. The user can dismiss it, and the next failure after an answer shows it again. It lies in React Aria's top layer, so it stays usable over an open sheet of the touch shell and a tap on it does not close that sheet.
- `apps/web/src/session/session.ts`: after a failed read, the session of a signed-in user is read again every 15 seconds while the page is visible. The first answer also has the reads that the screens show as failed made again.
- `apps/web/src/workbench/Workbench.tsx` and `apps/web/src/touch/TouchModel.tsx`: the return to the window reads the open model too, and a failure of that read took the panels or the view away in the same way. Each shell now keeps them and says above them that the model could not be read again. A first read that fails shows its message as before.
- `packages/texts/src/en.ts`: three texts.
- [ADR-0016](../adr/0016-end-user-authentication-and-https.md) records what a page does when a read of the session gets no answer about it, and `docs/testing.md` names the GUI flows.

No Archi source was ported: Archi has no session.

## Tests

- `apps/web/test/sessionUnanswered.test.tsx`, 21 tests:
  - a later read that gets a `503`, a `429`, nothing, a proxy's page with a `502` or a `200`, or JSON that is no session keeps the workbench and a typed password;
  - the same for the touch shell, a cancelled read, a browser that is offline, the required change of the password, and the sign-in screen;
  - after a failure, a `401` of the session or of another call shows the sign-in screen, and another user's session builds the screens anew;
  - a first read that fails shows the message, and so does a page that hears of a sign-out in another tab while the session cannot be read;
  - the session is read again by itself, and not while the page is in the background;
  - the workbench and the touch shell's view stay while nothing of the app-api answers.
- `tests/gui/specs/session.spec.ts` and `touch-shell-account.spec.ts`: one flow each, in which every call gets a `503` when the user returns to the window after more than a minute. `tests/gui/support.ts` holds the two steps that they share.

Mutations, over the 21 unit tests:

- With every failed read showing the message, as before, 15 fail.
- With the shells' earlier handling of a failed read of the model, the two tests of the open model fail.
- Without the repeated read, without the check that the browser is offline, without the text for it, and without the failed reads made again, one test fails each.
- Without the mark of the top layer, one unit test fails, and the touch flow fails on the phone and the PC, the two projects tried.

## Validation

- `pnpm check` passes: 6,640 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `0c7ab0c` (`origin/main`): 173 of 173 steps.
- The GUI specs `session` and `touch-shell-account`: 16 of 16 flows, on the desktop and the three touch projects.
- After these runs only a comment in `tests/gui/support.ts` and this summary changed.
- Looked at in a browser with recorded answers: the message in the workbench, the library, and over a dialog, in the light and the dark theme, and in the touch shell on a phone and a tablet.
- Not run: the other GUI specs, which run in the pull request's CI, and the WebKit projects.

## Known limitations

- A panel whose own later read fails still shows its failure in place of its content, in both shells: the Properties and the other panels of the workbench, the details and the lists of the touch shell, and the lists of the library, the administration, and some dialogs. When nothing of the app-api answers, a dialog that such a panel opened goes with it, such as New Multiple in the user properties. The content comes back by itself when the read of the session failed too and is answered, but not what was typed. [#596](https://github.com/SynArch-NL/WebArchi/issues/596) holds this work with its places.
- While a modal dialog of the browser is open, the message shows behind it, dimmed. It can be dismissed only after the dialog closes, and a screen reader does not find it until then. The dialog in which a user must change the password first does not close, so there the message is never told.
