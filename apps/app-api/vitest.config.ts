import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Many tests of a route sign users in, hash passwords, or read a whole model, and take one or
    // two seconds of vitest's default of 5 on a quiet machine. The limit only ends a test that
    // hangs, so it is one that a busy machine does not reach (#565, as #462 did for the web). A test
    // that guards the cost of its code counts work, or holds a time of its own.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
