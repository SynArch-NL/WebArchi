// @vitest-environment happy-dom

// What the click of a finger or a pen presses (#663), by the rule of `pressedClicks.ts` that
// `main.tsx` starts for the page, and `setup.ts` for every test. The events are those that a browser
// gives at a tap: Chromium sends the click to what lies under the finger at the release.

import { cleanup, render, screen } from '@testing-library/react';
import { Button } from 'react-aria-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const AT = { x: 100, y: 200 };
const onClick = vi.fn<(name: string) => void>();
/** What lies on top at `AT` by now; elsewhere the test says what an event reaches. */
let onTop: Element | null;
let now: number;

beforeEach(() => {
  onClick.mockReset();
  onTop = null;
  now = 1000;
  vi.spyOn(document, 'elementFromPoint').mockImplementation((x) => (x === AT.x ? onTop : null));
  const clicked = (name: string) => () => {
    onClick(name);
  };
  render(
    <div onClick={clicked('the page')}>
      <button type="button" onClick={clicked('Fit')}>
        <span>⤢</span>
      </button>
      <button type="button" onClick={clicked('Undo')}>
        Undo
      </button>
      <label>
        Name
        <input onClick={clicked('the field')} />
      </label>
      <div role="img" aria-label="View" data-view="1" onClick={clicked('the view')}>
        <svg data-testid="figure" />
      </div>
      <Button onPress={clicked('Validator')}>Validator</Button>
    </div>,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const undo = () => screen.getByRole('button', { name: 'Undo' });
const fit = () => screen.getByText('⤢');
const figure = () => screen.getByTestId('figure');
/** The controls whose click reached them, in order; the page hears of each one after them. */
const pressed = () =>
  onClick.mock.calls.map(([name]) => name).filter((name) => name !== 'the page');

/** Sends an event at the time that the test is at; `false` when it was prevented. */
function send(on: Element, event: Event): boolean {
  Object.defineProperty(event, 'timeStamp', { value: now });
  return on.dispatchEvent(event);
}
const touch = { pointerType: 'touch', pointerId: 1, width: 20, height: 20 };
function pointer(type: string, on: Element, init: PointerEventInit = {}, at = AT) {
  return send(
    on,
    new PointerEvent(type, {
      ...{ bubbles: true, cancelable: true, clientX: at.x, clientY: at.y },
      ...{ ...touch, ...init },
    }),
  );
}
const click = (on: Element, detail = 1) =>
  send(on, new MouseEvent('click', { bubbles: true, cancelable: true, detail }));

/** A tap that begins on one element, while another one is on top there when the finger lifts. */
function tap(on: Element, under: Element = on, init: PointerEventInit = {}, at = AT) {
  onTop = at === AT ? on : onTop;
  pointer('pointerdown', on, init, at);
  now += 100;
  onTop = at === AT ? under : onTop;
  pointer('pointerup', on, init, at);
  now += 5;
  return click(under);
}

describe('the click of a press', () => {
  it.each(['touch', 'pen'])('of a %s goes to what it began on, not to what came there', (by) => {
    expect(tap(figure(), undo(), { pointerType: by })).toBe(false);
    expect(pressed()).toEqual(['the view']);
  });

  it('presses a control that something covers by then', () => {
    tap(fit(), undo());
    expect(pressed()).toEqual(['Fit']);
  });

  it('presses once a control of react-aria that something covers by then', async () => {
    tap(screen.getByRole('button', { name: 'Validator' }), undo());
    // It would press itself 80 ms after a release without a click.
    await new Promise((resolve) => {
      window.setTimeout(resolve, 150);
    });
    expect(pressed()).toEqual(['Validator']);
  });

  it('presses nothing when what it began on is gone', () => {
    const from = fit();
    pointer('pointerdown', from);
    from.closest('button')?.remove();
    onTop = undo();
    // The browser gives the release to what is there.
    pointer('pointerup', undo());
    expect(click(undo())).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('takes the link or button around the place as one control', () => {
    expect(tap(fit(), screen.getAllByRole('button')[0])).toBe(true);
    expect(pressed()).toEqual(['Fit']);
  });

  it('goes where the browser gave it while nothing came there, as WebKit does beside a control', () => {
    pointer('pointerdown', figure());
    onTop = figure();
    pointer('pointerup', figure());
    expect(click(undo())).toBe(true);
    expect(pressed()).toEqual(['Undo']);
  });

  it('is left to the browser for a mouse, and for the press of a screen reader', () => {
    expect(tap(figure(), undo(), { pointerType: 'mouse' })).toBe(true);
    expect(tap(figure(), undo(), { width: 0, height: 0 })).toBe(true);
    expect(pressed()).toEqual(['Undo', 'Undo']);
  });
});

describe('a click that no press of a finger gave', () => {
  it('goes where it went: of the keys, of a screen reader, and of the page', () => {
    pointer('pointerdown', figure());
    onTop = undo();
    pointer('pointerup', figure());
    expect(click(undo(), 0)).toBe(true);
    undo().click();
    expect(pressed()).toEqual(['Undo', 'Undo']);
  });

  it('follows from the one of its label', () => {
    onTop = screen.getByText('Name');
    tap(screen.getByText('Name'));
    expect(pressed()).toEqual(['the field']);
  });

  it('is not taken for the one of a press that gave none, as one that scrolled', () => {
    pointer('pointerdown', figure());
    onTop = undo();
    pointer('pointercancel', figure());
    expect(click(undo())).toBe(true);
    pointer('pointerdown', figure());
    pointer('pointerup', figure());
    now += 1000;
    expect(click(undo())).toBe(true);
    expect(pressed()).toEqual(['Undo', 'Undo']);
  });

  it('is not taken for the one of a press that gave its own', () => {
    tap(figure());
    onTop = undo();
    expect(click(undo())).toBe(true);
    expect(pressed()).toEqual(['the view', 'Undo']);
  });
});

describe('the second tap of a double tap', () => {
  it('in a view presses nothing that came there after the first', () => {
    tap(figure());
    now += 150;
    expect(tap(undo())).toBe(false);
    expect(pressed()).toEqual(['the view', 'the view']);
  });

  it('presses a control beside the first that was there already', () => {
    tap(figure());
    now += 150;
    tap(undo(), undo(), {}, { x: AT.x + 20, y: AT.y });
    expect(pressed()).toEqual(['the view', 'Undo']);
  });

  it.each([
    { what: 'later', wait: 400, at: AT },
    { what: 'elsewhere', wait: 150, at: { x: AT.x + 40, y: AT.y } },
  ])('is a tap of its own when it comes $what', ({ wait, at }) => {
    tap(figure());
    now += wait;
    tap(undo(), undo(), {}, at);
    expect(pressed()).toEqual(['the view', 'Undo']);
  });

  it('is none after a long press, whose menu lies under the finger', () => {
    pointer('pointerdown', figure());
    now += 600;
    onTop = undo();
    pointer('pointerup', figure());
    now += 150;
    tap(undo());
    expect(pressed()).toEqual(['Undo']);
  });

  it('is none after a double tap, whose picker may lie there', () => {
    tap(figure());
    now += 100;
    tap(figure());
    now += 100;
    tap(undo());
    expect(pressed()).toEqual(['the view', 'the view', 'Undo']);
  });

  it('on a control presses what came there, as only a view knows a double tap', () => {
    tap(fit());
    now += 150;
    tap(undo());
    expect(pressed()).toEqual(['Fit', 'Undo']);
  });
});
