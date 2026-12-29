// Whether the user went on since they asked for something, for both shells, the views, and the model tree
// (#602). A new object, or one that a Redo makes again, shows only after the app-api's answer and a read.
// The app then selects it by itself, as Archi does at once. When the user went on meanwhile, the object is
// there and nothing else happens: the user's own selection stays, with what is typed there, and no name is
// edited in place. A new view then opens behind the active one, or not at all where one view shows.
//
// - The user went to something else: each selection that they made since, also of the same item of the model
//   tree, or beside every figure, which shows the view itself (`useUserSelection`); and another address, such
//   as another view of the touch shell (`useRoute`). A sheet of the touch shell that they closed is none: it
//   only takes away what was in front. Nor is a press beside every figure while the view itself shows.
// - Or they are in the middle of something as the object shows: a field has the focus, also that of a name in
//   place; a dialog or a menu is open; or a sheet of the touch shell that they opened since, such as the one
//   for the next new object. So what is typed or chosen there stays, whatever it belongs to, and a menu acts
//   on what it was opened for. It goes by that moment alone: what they typed and left before counts for
//   nothing, such as a search for the object itself. A gesture in a view therefore takes the focus out of
//   the field that had it. A sheet that was open before is none, as a new object can be asked for in one
//   that stays, nor is the sheet of an object, which goes with the selection.
// - What the app selects and where it goes by itself is no going on: what is left when an object goes, a new
//   ID, a view that is gone, a generated view, and the new object or the new view itself.
//
// Whoever asks for an object takes the question at that moment (`sinceNow`), and whatever shows the object
// asks it right before that. The question of a Redo is from when the Redo was asked for, and comes with its
// hook (`EditingContext.tsx`).

import { isField } from '../focusMoves.ts';

/** Whether the user went on since the moment that it was taken at, whenever it is asked. */
export type WentOn = () => boolean;

/** How often the user went to something else in this page. */
let times = 0;

/** The user goes to something else now. */
export function userWentOn(): void {
  times += 1;
}

/** The open sheets of the touch shell, each by its place in the order in which they opened. */
const sheets = new Set<number>();
let opened = 0;

/** A sheet opens in front of the screen; answers what to call as it closes. */
export function sheetOpened(): () => void {
  opened += 1;
  const sheet = opened;
  sheets.add(sheet);
  return () => {
    sheets.delete(sheet);
  };
}

/** Whether the user went to something else from now on, for what takes nothing out of their hands. */
export function movedSinceNow(): WentOn {
  const before = times;
  return () => times !== before;
}

/** Whether the user is in a field, a dialog, or a menu now, which a new selection would take away. */
export function isBusy(): boolean {
  const at = document.activeElement;
  return (
    (at !== null && isField(at)) || document.querySelector('dialog[open], [role="menu"]') !== null
  );
}

/** The question from now on. */
export function sinceNow(): WentOn {
  const moved = movedSinceNow();
  const before = opened;
  return () => moved() || isBusy() || [...sheets].some((sheet) => sheet > before);
}
