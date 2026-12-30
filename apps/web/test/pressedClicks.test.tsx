// @vitest-environment happy-dom

// What the click of a finger, a pen, or a mouse presses (#663), by the rule of `pressedClicks.ts` that
// `main.tsx` starts for the page, and `setup.ts` for every test. The events are those that a browser
// gives at a tap: Chromium sends the click to what lies under the finger at the release.

import { act, cleanup, render, screen } from '@testing-library/react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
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
    <div data-testid="page" onClick={clicked('the page')}>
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
      <MenuTrigger onOpenChange={clicked('More')}>
        <Button>More</Button>
        <Popover>
          <Menu>
            <MenuItem>Copy</MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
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
const page = () => screen.getByTestId('page');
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

/**
 * A tap that begins on one element, while another one is on top there when the finger lifts, which gets
 * the click of a finger or a pen.
 */
function tap(on: Element, under = on, init: PointerEventInit = {}, at = AT, clicks = under) {
  onTop = at === AT ? on : onTop;
  pointer('pointerdown', on, init, at);
  now += 100;
  onTop = at === AT ? under : onTop;
  pointer('pointerup', on, init, at);
  now += 5;
  return click(clicks);
}

describe('the click of a press', () => {
  it.each([
    { by: 'touch', clicks: 'Undo' },
    { by: 'pen', clicks: 'Undo' },
    // The browser gives it to what holds the press and the release.
    { by: 'mouse', clicks: 'the page' },
  ])('of a $by goes to what it began on, not to what came there', ({ by, clicks }) => {
    const of = clicks === 'Undo' ? undo() : page();
    expect(tap(fit(), undo(), { pointerType: by }, AT, of)).toBe(false);
    expect(pressed()).toEqual(['Fit']);
  });

  it.each([
    { by: 'mouse', moved: 11, gets: [] },
    { by: 'pen', moved: 11, gets: [] },
    { by: 'mouse', moved: 10, gets: ['Fit'] },
    { by: 'pen', moved: 10, gets: ['Fit'] },
    // The browser gives none after a finger that moved, but for a few pixels.
    { by: 'touch', moved: 11, gets: ['Fit'] },
  ])('of a $by that moved $moved pixels presses $gets', ({ by, moved, gets }) => {
    pointer('pointerdown', fit(), { pointerType: by });
    onTop = undo();
    pointer('pointerup', fit(), { pointerType: by }, { x: AT.x, y: AT.y - moved });
    click(page());
    expect(pressed()).toEqual(gets);
  });

  it('presses a control that something covers by then', () => {
    tap(fit(), undo());
    expect(pressed()).toEqual(['Fit']);
  });

  /** A control of react-aria presses itself 80 ms after a release on it that gave no click. */
  const pressesItself = () =>
    new Promise((resolve) => {
      window.setTimeout(resolve, 150);
    });
  it.each([
    { by: 'touch', clicks: 'Undo' },
    { by: 'mouse', clicks: 'the page' },
  ])(
    'of a $by presses neither a control of react-aria that something covers by then nor that',
    async ({ by, clicks }) => {
      const validator = screen.getByRole('button', { name: 'Validator' });
      onTop = validator;
      act(() => {
        pointer('pointerdown', validator, { pointerType: by });
      });
      now += 100;
      onTop = undo();
      act(() => {
        // The browser gives the release to what is there, at which react-aria gives the press up.
        pointer('pointerup', undo(), { pointerType: by });
        now += 5;
        expect(click(clicks === 'Undo' ? undo() : page())).toBe(false);
      });
      await pressesItself();
      expect(pressed()).toEqual([]);
    },
  );

  it('leaves the menu open that react-aria opens at the press of a mouse, over the page', async () => {
    const more = screen.getByRole('button', { name: 'More' });
    act(() => {
      pointer('pointerdown', more, { pointerType: 'mouse' });
    });
    expect(screen.getByRole('menu')).not.toBeNull();
    const underlay = screen.getByTestId('underlay');
    onTop = underlay;
    act(() => {
      pointer('pointerup', underlay, { pointerType: 'mouse' });
      click(page());
    });
    await pressesItself();
    expect(screen.getByRole('menu')).not.toBeNull();
    expect(pressed()).toEqual(['More']);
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

  it("is left to the browser for the press of a screen reader, and of the mouse's other buttons", () => {
    expect(tap(figure(), undo(), { width: 0, height: 0 })).toBe(true);
    expect(tap(figure(), undo(), { pointerType: 'mouse', button: 2 })).toBe(true);
    expect(pressed()).toEqual(['Undo', 'Undo']);
  });
});

describe('a click that no press gave', () => {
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
  it.each(['touch', 'pen', 'mouse'])(
    'of a %s in a view presses nothing that came there after the first',
    (pointerType) => {
      tap(figure(), figure(), { pointerType });
      now += 150;
      expect(tap(undo(), undo(), { pointerType })).toBe(false);
      expect(pressed()).toEqual(['the view', 'the view']);
    },
  );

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
