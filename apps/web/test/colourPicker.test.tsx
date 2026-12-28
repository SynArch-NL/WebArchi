// @vitest-environment happy-dom

// The colour picker behind a swatch, which both shells share (#305): what of the browser's picker it
// reports, and a picker that serves several objects. What it shows around an edit is the rule of
// appliedValue.test.tsx; the swatches of each shell are in appearance.test.tsx,
// appearanceDefaults.test.tsx, touchStyle.test.tsx, and touchTools.test.tsx.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { NO_COLOUR, useColourPicker } from '../src/model/colourPicker.ts';

afterEach(() => {
  cleanup();
});

/** A swatch of one object; it hands over what is chosen, and no edit follows. */
function Swatch({
  colour,
  of,
  onColour,
}: {
  colour: string | undefined;
  of: string;
  onColour: (colour: string, version: string | undefined) => void;
}) {
  const picker = useColourPicker('Colour', colour, onColour, {
    of,
    version: `v of ${colour ?? ''}`,
  });
  return <input ref={picker} type="color" aria-label="Colour" defaultValue={NO_COLOUR} />;
}

function showSwatch(colour: string | undefined) {
  const chosen: string[] = [];
  const versions: (string | undefined)[] = [];
  const client = new QueryClient();
  const swatch = (of: string) => (
    <QueryClientProvider client={client}>
      <EditingProvider modelId="m" canEdit>
        <Swatch
          colour={colour}
          of={of}
          onColour={(each, version) => {
            chosen.push(`${of} ${each}`);
            versions.push(version);
          }}
        />
      </EditingProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(swatch('first'));
  const picker = screen.getByLabelText<HTMLInputElement>('Colour');
  return {
    chosen,
    versions,
    picker,
    /** The click that opens the picker, by the mouse, the keyboard, or a program. */
    open: () => {
      picker.click();
    },
    /** The picker moves over a colour while it is open. */
    move: (value: string) => {
      picker.value = value;
      picker.dispatchEvent(new Event('input', { bubbles: true }));
    },
    /** The picker closes, and reports its choice. */
    close: () => {
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    },
    showOther: () => {
      rerender(swatch('second'));
    },
    /** Another colour is stored and read. */
    store: (value: string) => {
      colour = value;
      rerender(swatch('first'));
    },
  };
}

describe('the colour picker behind a swatch (#305)', () => {
  it('reports the choice once, when it closes, and only another colour', () => {
    const { chosen, picker, move, close } = showSwatch('#FF8080');
    expect(picker.value).toBe('#ff8080');
    move('#111111');
    move('#222222');
    expect(chosen).toEqual([]);
    close();
    close();
    expect(chosen).toEqual(['first #222222']);
  });

  it('reports black for a swatch without a colour, which shows as black', () => {
    const { chosen, picker, move, close } = showSwatch(undefined);
    expect(picker.value).toBe(NO_COLOUR);
    move(NO_COLOUR);
    close();
    expect(chosen).toEqual([`first ${NO_COLOUR}`]);
  });

  // Chromium gives the first colour back by an `input` event on Escape, and sends no `change`; nor
  // does it when the picker is moved back to that colour and closed with Enter or a press elsewhere.
  it('follows the stored colour again after a picker that gave its first colour back', () => {
    const { chosen, picker, open, move, store } = showSwatch('#111111');
    open();
    move('#222222');
    move('#111111');
    store('#333333');
    expect(picker.value).toBe('#333333');
    // The same when the other colour is read before the picker gives the first one back.
    open();
    move('#222222');
    store('#444444');
    expect(picker.value).toBe('#222222');
    move('#333333');
    expect(picker.value).toBe('#444444');
    store('#555555');
    expect(picker.value).toBe('#555555');
    expect(chosen).toEqual([]);
  });

  it('gives back the colour that it was opened with, also when another was read before it moved', () => {
    const { chosen, picker, open, move, close, store } = showSwatch('#111111');
    open();
    store('#333333');
    move('#222222');
    move('#111111');
    expect(picker.value).toBe('#333333');
    // The picker is still open when it is moved back by hand, and can be moved on.
    move('#222222');
    store('#444444');
    expect(picker.value).toBe('#222222');
    close();
    expect(chosen).toEqual(['first #222222']);
  });

  it('gives a choice the version of the colour on which it began, also one that is reported alone (#596)', () => {
    const { versions, picker, move, close, store } = showSwatch('#111111');
    move('#222222');
    store('#333333');
    close();
    store('#444444');
    picker.value = '#555555';
    close();
    expect(versions).toEqual(['v of #111111', 'v of #444444']);
  });

  it('shows another object its own colour, and leaves the one before what was chosen for it (#571)', () => {
    const { chosen, picker, move, close, showOther } = showSwatch('#ff8080');
    move('#222222');
    close();
    move('#333333');
    showOther();
    expect(picker.value).toBe('#ff8080');
    expect(chosen).toEqual(['first #222222', 'first #333333']);
    move('#222222');
    close();
    expect(chosen).toEqual(['first #222222', 'first #333333', 'second #222222']);
  });

  it('makes no choice for another object while it is open for the one before (#571)', () => {
    const { chosen, picker, open, move, close, showOther } = showSwatch('#ff8080');
    open();
    move('#333333');
    // A picker with a window of its own stays open, and goes on reporting.
    showOther();
    move('#444444');
    expect(picker.value).toBe('#ff8080');
    move('#555555');
    close();
    expect(picker.value).toBe('#ff8080');
    expect(chosen).toEqual(['first #333333']);
    open();
    move('#444444');
    close();
    expect(chosen).toEqual(['first #333333', 'second #444444']);
  });
});
