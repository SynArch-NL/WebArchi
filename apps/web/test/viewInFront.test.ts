// The view in front of the classic editor area, which a switch to the touch shell hands over while
// the view is still read (ADR-0020, the external review of #182).

import { describe, expect, it } from 'vitest';

import { viewInFront } from '../src/workbench/layout.ts';

const view = (viewId: string) => ({ id: `view:${viewId}`, params: { viewId } });
const panel = (id: string) => ({ id });

describe('the view in front of the editor area', () => {
  it('takes the active panel when it is a view, over the first group', () => {
    expect(
      viewInFront({
        activePanel: view('second'),
        activeGroup: { activePanel: view('second') },
        groups: [{ activePanel: view('first') }, { activePanel: view('second') }],
      }),
    ).toBe('second');
  });

  it('takes the view in front of the active group, or of any group, when a panel has the focus', () => {
    expect(
      viewInFront({
        activePanel: panel('properties'),
        activeGroup: { activePanel: panel('properties') },
        groups: [{ activePanel: panel('tree') }, { activePanel: view('shown') }],
      }),
    ).toBe('shown');
  });

  it('takes none when no view is in front', () => {
    expect(
      viewInFront({
        activePanel: panel('welcome'),
        groups: [{ activePanel: panel('welcome') }, { activePanel: panel('tree') }, {}],
      }),
    ).toBeUndefined();
  });
});
