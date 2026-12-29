// A gate in a test, such as before an answer of the app-api: what waits for `passed` goes on once the
// test opens it.

export interface Gate {
  readonly passed: Promise<void>;
  readonly open: () => void;
}

/** Those of the test file that were not opened with the rest (`openGates`). */
const made = new Set<Gate>();

export function gate(): Gate {
  let pass: () => void = () => undefined;
  const passed = new Promise<void>((resolve) => {
    pass = resolve;
  });
  const one: Gate = {
    passed,
    open: () => {
      pass();
    },
  };
  made.add(one);
  return one;
}

/** Opens every gate, for a clean-up: what a test that failed still held goes on, and reaches no other test. */
export function openGates(): void {
  made.forEach(({ open }) => {
    open();
  });
  made.clear();
}
