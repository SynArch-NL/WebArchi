// What a sign-out of this page waits for (`askForTheEnd` in session/session.ts; ADR-0016): the calls that
// change something and that nobody has answered yet (#580), which are every call of the app-api's client
// but a read (`api` in queries.ts), and the uploads, which send a file as it is; and the edits of the
// models that were asked for and are not over (#612), as one that waits for its turn is no call yet, and
// needs the session once it is one.

const underWay = new Set<Promise<unknown>>();

/** Counts a call that changes something as under way, until it is answered or fails. */
export function changing<T>(answer: Promise<T>): Promise<T> {
  const over = () => {
    underWay.delete(answer);
  };
  underWay.add(answer);
  answer.then(over, over);
  return answer;
}

/** When every call that is under way now is over, whatever became of it; nothing without one. */
export function changesOver(): Promise<unknown> | undefined {
  return underWay.size === 0 ? undefined : Promise.allSettled(underWay);
}

/** The edits of this page that are not over, of whatever model. */
const edits = new Set<Promise<void>>();

/** An edit is asked for: from here on it is under way or waits, until the answer is called. */
export function editAsked(): () => void {
  let end: () => void = () => undefined;
  const edit = new Promise<void>((resolve) => {
    end = resolve;
  });
  edits.add(edit);
  return () => {
    edits.delete(edit);
    end();
  };
}

/** Counts what an edit waits for before it is asked for as an edit, until it is answered or fails. */
export function forAnEdit<T>(answer: Promise<T>): Promise<T> {
  const over = editAsked();
  answer.then(over, over);
  return answer;
}

/** When every edit is over, and each that waited for one of them; nothing when there is none now. */
export function editsOver(): Promise<void> | undefined {
  const over = async () => {
    while (edits.size > 0) {
      await Promise.all(edits);
      // What waited for them is asked for within this task: the edit that was read for, or an Undo.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return edits.size === 0 ? undefined : over();
}
