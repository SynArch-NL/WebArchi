// @vitest-environment happy-dom

// The touch shell's action bar on a wide screen (#171, the external review of #184): it floats with
// its middle at the selection's, and stays whole inside the stage near either edge, by its width
// as drawn.

import { cleanup, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ActionBar, type ScreenBounds } from '../src/touch/ActionBar.tsx';
import { renderWithProviders } from './render.tsx';

/** Every element is 200 px wide as drawn; happy-dom lays nothing out. */
const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 200,
  });
});
afterAll(() => {
  if (offsetWidth === undefined) {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
  } else {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth);
  }
});
afterEach(() => {
  cleanup();
});

const STAGE = { width: 800, height: 600 };

/** The left of the bar's middle, for a selection on the stage. */
function middleFor(selection: ScreenBounds, stage = STAGE) {
  renderWithProviders(
    <ActionBar
      label="Actions of Client"
      actions={[
        { id: 'rename', label: 'Rename' },
        { id: 'details', label: 'Details' },
      ]}
      onAction={() => undefined}
      onMore={() => undefined}
      selection={selection}
      stage={stage}
      compact={false}
    />,
  );
  const left = screen.getByRole('toolbar', { name: 'Actions of Client' }).style.left;
  cleanup();
  return left;
}

describe('the floating action bar', () => {
  it("puts its middle at the selection's, below it", () => {
    expect(middleFor({ x: 300, y: 100, width: 120, height: 55 })).toBe('360px');
  });

  it('stays whole inside the stage near the left and the right edge', () => {
    // Half its width and the gap from the edge: 100 + 12.
    expect(middleFor({ x: 0, y: 100, width: 40, height: 55 })).toBe('112px');
    expect(middleFor({ x: 780, y: 100, width: 40, height: 55 })).toBe('688px');
    // A selection moved off the stage keeps the bar on it.
    expect(middleFor({ x: -500, y: 100, width: 40, height: 55 })).toBe('112px');
  });

  it("keeps its middle in the stage's middle when it is wider than the stage", () => {
    expect(middleFor({ x: 10, y: 10, width: 40, height: 55 }, { width: 150, height: 600 })).toBe(
      '75px',
    );
  });
});
