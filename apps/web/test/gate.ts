// A gate in a test, such as before an answer of the app-api: what waits for `passed` goes on once the
// test opens it.

export interface Gate {
  readonly passed: Promise<void>;
  readonly open: () => void;
}

export function gate(): Gate {
  let pass: () => void = () => undefined;
  const passed = new Promise<void>((resolve) => {
    pass = resolve;
  });
  return {
    passed,
    open: () => {
      pass();
    },
  };
}
