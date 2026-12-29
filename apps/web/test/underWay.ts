// The clean-up after a test that holds what an edit reads or sends: the page counts its edits and calls
// (`api/changesUnderWay.ts`), and a sign-out of the next test would wait for what a failed test left there.

import { cleanup, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

import { changesOver, editsOver } from '../src/api/changesUnderWay.ts';
import { openGates } from './gate.ts';

/** Takes the screens away, opens every gate, and waits until nothing is counted any more. */
export async function endUnderWay(): Promise<void> {
  cleanup();
  openGates();
  await waitFor(() => {
    expect([editsOver(), changesOver()]).toEqual([undefined, undefined]);
  });
}
