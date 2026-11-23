// The view in front of the classic editor area, which a switch to the touch shell hands over while
// the view is still read (ADR-0020, the external review of #182 and the agent's review after it).

import { describe, expect, it } from 'vitest';

import { viewInFront } from '../src/workbench/layout.ts';

const view = (viewId: string) => ({ id: `view:${viewId}`, params: { viewId } });
const panel = (id: string) => ({ id });

describe('the view in front of the editor area', () => {
  it('takes the view activated last while it is in front, also when a panel has the focus', () => {
    expect(
      viewInFront(
        {
          activePanel: panel('properties'),
          groups: [{ activePanel: view('first') }, { activePanel: view('opened') }],
        },
        'view:opened',
      ),
    ).toBe('opened');
  });

  it('takes the active view over a view activated last that is no longer in front', () => {
    // The view activated last is behind another tab of its group, or closed.
    expect(
      viewInFront(
        {
          activePanel: view('second'),
          groups: [{ activePanel: view('first') }, { activePanel: view('second') }],
        },
        'view:hidden',
      ),
    ).toBe('second');
  });

  it('takes the first view in front of a group when neither tells', () => {
    expect(
      viewInFront({
        activePanel: panel('tree'),
        groups: [{ activePanel: panel('tree') }, { activePanel: view('shown') }],
      }),
    ).toBe('shown');
  });

  it('takes none when no view is in front', () => {
    expect(
      viewInFront(
        {
          activePanel: panel('welcome'),
          groups: [{ activePanel: panel('welcome') }, { activePanel: panel('tree') }, {}],
        },
        'view:closed',
      ),
    ).toBeUndefined();
  });
});
