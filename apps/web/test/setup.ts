// The setup of every test file of the web (`vitest.config.ts`).

import { configure } from '@testing-library/react';

import { leaveKeysToInputMethod } from '../src/compositionKeys.ts';
import { keepClicksToTheirPress } from '../src/pressedClicks.ts';
import { observeSight } from './inSight.ts';

// The longest that a test waits for the screen to reach a state (`waitFor`, `findBy…`). Such a
// wait is not a guard: it ends as soon as its state is there, and its limit only bounds a test that
// would otherwise hang. On a busy machine, happy-dom, jsdom, and React render several times slower,
// and Testing Library's default of 1 s, and the 5 s that `render.tsx` set before, ran out while the
// code was correct (#462). The test timeout of `vitest.config.ts` stays well above it. A wait that
// guards a time (that something does not happen, or happens within a delay of the product) states
// its own limit and says what it guards.
configure({ asyncUtilTimeout: 20_000 });

// As in the page that `main.tsx` starts: the keys of an input method do not reach a control (#621), and a
// click presses only what its press began on (#663). `fireEvent.click` and `element.click()` send one
// without a press, which that rule leaves alone. And all of the page is in sight (`inSight.ts`).
if (typeof document !== 'undefined') {
  observeSight();
  leaveKeysToInputMethod();
  keepClicksToTheirPress();
}
