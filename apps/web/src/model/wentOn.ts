// Whether the user went on since they asked for something, for both shells, the views, and the model tree
// (#602). A new object, or one that a Redo makes again, shows only after the app-api's answer and a read.
// The app then selects it by itself, as Archi does at once. When the user went on meanwhile, the object is
// there and nothing else happens: the user's own selection stays, with what is typed there, and no name is
// edited in place. A new view then opens behind the active one, or not at all where one view shows.
//
// - The user goes on by every selection that they make, also of nothing or of the same item of the model
//   tree (`useUserSelection`), and by going to another address, such as another view of the touch shell
//   (`useRoute`).
// - What the app selects and where it goes by itself is no going on: what is left when an object goes, a new
//   ID, a view that is gone, and the new object or the new view itself.
// - Nor is typing where the user was already. The new object is selected then, and what was typed is
//   dropped with its notice (`leaving.ts`).
//
// Whoever asks for an object takes the question at that moment (`sinceNow`), and whatever shows the object
// asks it right before that. The question of a Redo is from when the Redo was asked for, and comes with its
// hook (`EditingContext.tsx`).

/** Whether the user went on since the moment that it was taken at, whenever it is asked. */
export type WentOn = () => boolean;

/** How often the user went on in this page. */
let times = 0;

/** The user goes on now. */
export function userWentOn(): void {
  times += 1;
}

/** The question from now on. */
export function sinceNow(): WentOn {
  const before = times;
  return () => times !== before;
}
