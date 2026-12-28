// @vitest-environment happy-dom

// Every panel of the workbench's dock tells what it shows whether it is in sight (#573), so that its
// dialogs wait until it is (`modalDialog.test.tsx`): the test goes through `PANELS`, so that a new panel
// cannot leave it out. What tells it is a stand-in here, which shows nothing of the panel: a panel that
// is not in it draws itself, and fails without its workbench or shows something else.

import { cleanup, render } from '@testing-library/react';
import type { IDockviewPanelProps } from 'dockview-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { HideablePanel } from '../src/shells/inSight.tsx';
import { startI18n } from '../src/i18n/index.ts';
import { PANELS } from '../src/workbench/panels.tsx';

/** The panels that the stand-in was given. */
const told = vi.hoisted(() => [] as unknown[]);
vi.mock('../src/shells/inSight.tsx', async (original) => ({
  ...(await original<object>()),
  PanelInSight: ({ panel }: { panel: HideablePanel }) => {
    told.push(panel);
    return 'in sight or not';
  },
}));

startI18n();
afterEach(() => {
  cleanup();
  told.length = 0;
});

describe('the panels of the dock (#573)', () => {
  it.each(Object.entries(PANELS))('%s tells whether it is in sight', (_name, Panel) => {
    const api = { isVisible: false } as IDockviewPanelProps['api'];
    const { container } = render(<Panel {...({ api, params: {} } as IDockviewPanelProps)} />);
    expect(container.textContent).toBe('in sight or not');
    expect(new Set(told)).toEqual(new Set([api]));
  });
});
