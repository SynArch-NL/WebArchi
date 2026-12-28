// Whether the user went on since they asked for something, for both shells, the views, and the model tree
// (#602). A new object, or one that a Redo makes again, shows only after the app-api's answer and a read.
// The app then selects it by itself, as Archi does at once. When the user went on meanwhile, the object is
// there and nothing else happens: the user's own selection stays, with what is typed there, and no name is
// edited in place. A new view then opens behind the active one, or not at all where one view shows.
//
// - The user goes on by every selection of something that they make, also of the same item of the model tree
//   (`useUserSelection`); by going to another address, such as another view of the touch shell (`useRoute`);
//   and by starting to edit a name in place, in a view or in the tree.
// - They go on by typing too, also in a field of what was selected already, so that the text stays with its
//   field and its focus. It counts from the first character, in any field of the page (`followTyping`).
// - Selecting nothing is no going on: a press beside every figure, or a sheet of the touch shell that closes.
// - What the app selects and where it goes by itself is none either: what is left when an object goes, a new
//   ID, a view that is gone, a generated view, and the new object or the new view itself.
//
// Whoever asks for an object takes the question at that moment (`sinceNow`), and whatever shows the object
// asks it right before that. The question of a Redo is from when the Redo was asked for, and comes with its
// hook (`EditingContext.tsx`).

/** Whether the user went on since the moment that it was taken at, whenever it is asked. */
export type WentOn = () => boolean;

/** How often the user went to something else in this page, and how often they typed. */
let moves = 0;
let typed = 0;

/** The user goes on to something else now. */
export function userWentOn(): void {
  moves += 1;
}

/**
 * Follows what the user types in any field of the page, until the function that it gives is called. A
 * choice, a check box, or a colour is no typing: it applies by itself, and its event is no `InputEvent`.
 */
export function followTyping(): () => void {
  const onInput = (event: Event) => {
    if (event instanceof InputEvent) {
      typed += 1;
    }
  };
  document.addEventListener('input', onInput, true);
  return () => {
    document.removeEventListener('input', onInput, true);
  };
}

/** The question from now on. */
export function sinceNow(): WentOn {
  const [moved, wrote] = [moves, typed];
  return () => moves !== moved || typed !== wrote;
}

/** The same without the typing, for what follows the user's own selection and takes no field away. */
export function movedSinceNow(): WentOn {
  const before = moves;
  return () => moves !== before;
}
