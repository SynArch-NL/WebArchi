// The calls of this page that change something and that nobody has answered yet: every call of the
// app-api's client but a read (`api` in queries.ts), and the uploads, which send a file as it is.
// A sign-out waits for them (`askForTheEnd` in session/session.ts; ADR-0016, #580).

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
