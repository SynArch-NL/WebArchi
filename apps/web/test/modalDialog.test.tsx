// @vitest-environment happy-dom

// What every modal dialog gets from `useModalDialog`, the one way that a dialog opens in both shells
// (#305): the focus on its first control when it opens, and back on what opened it when it closes. And
// what the question and the font dialog take the focus with. A dialog that the browser closes, although
// its component goes on, is shown again as it was; one with nothing under way ends as its Cancel does
// (#595). Escape, which the hook answers so that it does not come to that, but for an input method's.
// And that a dialog answers its own `cancel` alone. The browser is imitated here, step by step; the GUI
// flows of `templates.spec.ts` press Escape and leave a file chooser in a real one. What each dialog of
// the web gives the hook as its Cancel is in `dialogCancel.test.tsx`.
// Then the dialog of a panel that goes behind another tab, comes back, or is moved, with the real dock
// for the last (#573), also when the browser closes it in between; `browserDialogs.ts` opens a dialog as
// the browsers do.

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DockviewReact, type DockviewApi, type IDockviewPanelProps } from 'dockview-react';
import { useRef, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { useModalDialog } from '../src/dialog/useModalDialog.ts';
import { startI18n } from '../src/i18n/index.ts';
import { ChangePasswordDialog } from '../src/session/ChangePasswordDialog.tsx';
import { PanelInSight, type HideablePanel } from '../src/shells/inSight.tsx';
import { useBrowserDialogs } from './browserDialogs.ts';
import { renderWithProviders } from './render.tsx';

startI18n();
const { opened: timesOpened, names } = useBrowserDialogs();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function TwoButtons({ onClose }: { onClose: () => void }) {
  const second = useRef<HTMLButtonElement>(null);
  const modal = useModalDialog(onClose, { first: second });
  return (
    <dialog {...modal}>
      <button type="button">First</button>
      <button ref={second} type="button" onClick={onClose}>
        Second
      </button>
    </dialog>
  );
}

function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open
      </button>
      {open ? (
        <TwoButtons
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function OwnKeys({ onKey, onClose }: { onKey: (key: string) => void; onClose: () => void }) {
  const modal = useModalDialog(onClose, {
    onKeyDown(event) {
      onKey(event.key);
    },
  });
  return (
    <dialog {...modal}>
      <button type="button">Key</button>
    </dialog>
  );
}

const nothing = () => undefined;

describe('a modal dialog (#305)', () => {
  it('opens with the focus on the control it names, and gives it back to its opener', () => {
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('dialog')).toHaveProperty('open', true);
    const second = screen.getByRole('button', { name: 'Second' });
    expect(document.activeElement).toBe(second);
    fireEvent.click(second);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('asks a question with the focus on Yes', () => {
    render(
      <ConfirmDialog title="Delete" question="Sure?" onConfirm={nothing} onCancel={nothing} />,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Yes' }));
  });

  it('keeps the keys pressed in it from the components that render it, and from the page', () => {
    const [component, page] = [vi.fn(), vi.fn()];
    window.addEventListener('keydown', page);
    onTestFinished(() => {
      window.removeEventListener('keydown', page);
    });
    render(
      <div role="tree" onKeyDown={component}>
        <ConfirmDialog title="Delete" question="Sure?" onConfirm={nothing} onCancel={nothing} />
      </div>,
    );
    for (const key of ['Enter', 'z', 'Escape']) {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Yes' }), { key });
    }
    expect(component).not.toHaveBeenCalled();
    expect(page).not.toHaveBeenCalled();
  });

  it('has its own keys from the hook, all but the Escape that cancels it, and keeps those too', () => {
    const [own, page, ends] = [vi.fn(), vi.fn(), vi.fn()];
    window.addEventListener('keydown', page);
    onTestFinished(() => {
      window.removeEventListener('keydown', page);
    });
    render(<OwnKeys onKey={own} onClose={ends} />);
    for (const key of ['Enter', 'z', 'Escape']) {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Key' }), { key });
    }
    expect(own.mock.calls).toEqual([['Enter'], ['z']]);
    expect(ends).toHaveBeenCalledTimes(1);
    expect(page).not.toHaveBeenCalled();
  });

  it('asks for a font with the focus on its name, whose text is chosen to type over it, until Enter', () => {
    const font = { name: 'Arial', height: 9, bold: false, italic: false, colour: '#000000' };
    const choose = vi.fn();
    render(<FontDialog font={font} onChoose={choose} onCancel={nothing} />);
    const name = screen.getByLabelText<HTMLInputElement>('Font:');
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, font.name.length]);
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(choose.mock.calls).toEqual([[font]]);
  });
});

/** A dialog as those of the web are: its Cancel ends it, and waits while it saves. */
function Saving({
  name,
  saving = false,
  failure,
  onClose,
  children,
}: {
  name: string;
  saving?: boolean;
  failure?: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  const modal = useModalDialog(() => {
    if (!saving) {
      onClose();
    }
  });
  return (
    <dialog {...modal} aria-label={name}>
      <input aria-label={`Text of ${name}`} />
      <button type="button" disabled={saving}>
        OK of {name}
      </button>
      {failure === undefined ? null : <p role="alert">{failure}</p>}
      {children}
    </dialog>
  );
}

/** A button that opens a `Saving`, as a screen does. */
function Screen({ saving = false, failure }: { saving?: boolean; failure?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open
      </button>
      {open ? (
        <Saving
          name="Names"
          saving={saving}
          {...(failure === undefined ? {} : { failure })}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

/** Two dialogs, of which the upper one ends at once. */
function OverAnother({ onLowerClose }: { onLowerClose: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Saving name="Lower" onClose={onLowerClose} />
      {open ? (
        <Saving
          name="Upper"
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

/** The `cancel` that a page cannot prevent, after which the browser closes the dialog. */
function cancelled(element: HTMLDialogElement) {
  fireEvent(element, new Event('cancel', { cancelable: false }));
  element.removeAttribute('open');
  // The browser takes the focus out of the dialog.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && element.contains(focused)) {
    focused.blur();
  }
}

/** The `close` of a dialog that has closed, which the browser sends in a task of its own. */
function closed(element: HTMLDialogElement) {
  fireEvent(element, new Event('close'));
}

function opened(name: string): HTMLDialogElement {
  return screen.getByRole<HTMLDialogElement>('dialog', { name });
}

/** The screen with its dialog open, a text typed in it, and then `saving`. */
function saves() {
  const { rerender, container } = render(<Screen />);
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Text of Names' });
  field.focus();
  fireEvent.change(field, { target: { value: 'typed' } });
  rerender(<Screen saving />);
  return { rerender, container, opener, field };
}

describe('a modal dialog that the browser closes against its will (#595)', () => {
  it('is there again while it saves, with its fields as they were and the focus where it was', () => {
    const { rerender, opener, field } = saves();
    const dialog = opened('Names');
    // Every further Escape closes it again.
    for (let press = 0; press < 3; press += 1) {
      cancelled(dialog);
      expect(dialog.open).toBe(false);
      closed(dialog);
      expect(dialog.open).toBe(true);
      expect(field.value).toBe('typed');
      expect(document.activeElement).toBe(field);
    }
    // Once nothing is under way, it ends as its Cancel does, and its button opens it again.
    rerender(<Screen />);
    cancelled(dialog);
    closed(dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    expect(opened('Names').open).toBe(true);
  });

  it('shows the failure of a save that ends in the same moment, and nothing after one that is done', () => {
    const { rerender, container } = saves();
    const dialog = opened('Names');
    cancelled(dialog);
    rerender(<Screen failure="Refused" />);
    closed(dialog);
    expect(dialog.open).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('Refused');

    // A save that is done takes the dialog out of the page before its `close` comes, which can come
    // before its component is told as well.
    rerender(<Screen saving />);
    cancelled(dialog);
    container.remove();
    closed(dialog);
    expect(dialog.open).toBe(false);
    cleanup();
    closed(dialog);
    expect(dialog.open).toBe(false);
  });

  it('is asked as by Cancel when it was closed without a `cancel`', () => {
    const { rerender } = saves();
    const dialog = opened('Names');
    dialog.removeAttribute('open');
    closed(dialog);
    expect(dialog.open).toBe(true);
    // A `cancel` that the dialog prevented closes nothing, and does not answer a later `close`.
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    rerender(<Screen />);
    dialog.removeAttribute('open');
    closed(dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the dialog under it, which the browser cancels and closes with it, and stays on top', () => {
    const lowerEnds = vi.fn();
    render(
      <>
        <Saving name="Lower" onClose={lowerEnds} />
        <Saving name="Upper" saving onClose={nothing} />
      </>,
    );
    const [lower, upper] = [opened('Lower'), opened('Upper')];
    expect(names()).toEqual(['Lower', 'Upper']);
    cancelled(upper);
    cancelled(lower);
    closed(upper);
    closed(lower);
    expect([lower.open, upper.open]).toEqual([true, true]);
    expect(names().slice(2)).toEqual(['Lower', 'Upper']);
    // One that the page can prevent is prevented, and a `close` without one asks nothing either.
    expect(fireEvent(lower, new Event('cancel', { cancelable: true }))).toBe(false);
    lower.removeAttribute('open');
    closed(lower);
    expect(lowerEnds).not.toHaveBeenCalled();
  });

  it('keeps the dialog under it, also when it ends at once, before the browser cancels that one', async () => {
    const lowerEnds = vi.fn();
    render(<OverAnother onLowerClose={lowerEnds} />);
    const [lower, upper] = [opened('Lower'), opened('Upper')];
    cancelled(upper);
    expect(upper.isConnected).toBe(false);
    cancelled(lower);
    closed(lower);
    expect(lower.open).toBe(true);
    expect(lowerEnds).not.toHaveBeenCalled();
    // The browser's next request, in a later task, is for the one that is on top then.
    await new Promise<void>((resolve) => {
      setTimeout(resolve);
    });
    cancelled(lower);
    expect(lowerEnds).toHaveBeenCalledTimes(1);
  });

  it('ends one dialog with each of two requests that it can prevent, however fast they come', () => {
    const lowerEnds = vi.fn();
    render(<OverAnother onLowerClose={lowerEnds} />);
    const [lower, upper] = [opened('Lower'), opened('Upper')];
    fireEvent(upper, new Event('cancel', { cancelable: true }));
    expect(upper.isConnected).toBe(false);
    expect(lowerEnds).not.toHaveBeenCalled();
    fireEvent(lower, new Event('cancel', { cancelable: true }));
    expect(lowerEnds).toHaveBeenCalledTimes(1);
  });

  it('is there again as the forced change of a password, which has no way out, where one typed', () => {
    renderWithProviders(<ChangePasswordDialog forced onClose={nothing} />);
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    // Its first control, which has the focus when it opens, does not take it from another one.
    expect(document.activeElement).toBe(screen.getByLabelText('Current password'));
    const next = screen.getByLabelText('New password');
    next.focus();
    cancelled(dialog);
    closed(dialog);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(next);
  });
});

describe('the `cancel` that a modal dialog answers (#595)', () => {
  it('is its own, not the one of a file input in it, whose chooser the user left', () => {
    const ends = vi.fn();
    render(
      <Saving name="Names" onClose={ends}>
        <input type="file" aria-label="File" />
      </Saving>,
    );
    const heard = vi.fn();
    const dialog = opened('Names');
    dialog.addEventListener('cancel', heard);
    fireEvent(screen.getByLabelText('File'), new Event('cancel', { bubbles: true }));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ends).not.toHaveBeenCalled();
    // Its own is always prevented: the component ends the dialog, not the browser.
    expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);
    expect(ends).toHaveBeenCalledTimes(1);
  });

  it('is its own, not the one of a question within it, in whatever way that is cancelled', () => {
    const [manager, question] = [vi.fn(), vi.fn()];
    const { rerender } = render(<Saving name="Manager" onClose={manager} />);
    rerender(
      <Saving name="Manager" onClose={manager}>
        <ConfirmDialog title="Delete" question="Sure?" onConfirm={nothing} onCancel={question} />
      </Saving>,
    );
    const dialog = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Delete' });
    // The browser's own, as at back in the touch shell; one that cannot be prevented; a `close`
    // without one; and Escape, with the focus nowhere and in the question.
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(question).toHaveBeenCalledTimes(1);
    cancelled(dialog);
    closed(dialog);
    expect(question).toHaveBeenCalledTimes(2);
    dialog.removeAttribute('open');
    closed(dialog);
    expect(question).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(question).toHaveBeenCalledTimes(4);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Yes' }), { key: 'Escape' });
    expect(question).toHaveBeenCalledTimes(5);
    expect(manager).not.toHaveBeenCalled();
  });
});

describe('Escape in a modal dialog (#595)', () => {
  /** Escape pressed at an element; whether the page kept it from the browser. */
  function escape(at: Element): boolean {
    return !fireEvent.keyDown(at, { key: 'Escape' });
  }

  it('is answered while no control has the focus, and does not get to the browser', () => {
    const { rerender } = saves();
    const dialog = opened('Names');
    for (let press = 0; press < 3; press += 1) {
      expect(escape(document.body)).toBe(true);
      expect(dialog.open).toBe(true);
    }
    // Another key is none of the dialog.
    expect(fireEvent.keyDown(document.body, { key: 'a' })).toBe(true);
    rerender(<Screen />);
    expect(escape(document.body)).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    // Without a dialog, the key is the page's again.
    expect(escape(document.body)).toBe(false);
  });

  it('is for the dialog on top alone, once, and not for it when a control took the key', () => {
    const [lower, upper] = [vi.fn(), vi.fn()];
    render(
      <>
        <Saving name="Lower" onClose={lower} />
        <ConfirmDialog title="Upper" question="Sure?" onConfirm={nothing} onCancel={upper} />
      </>,
    );
    escape(document.body);
    expect(upper).toHaveBeenCalledTimes(1);
    // The question answers the key itself while the focus is in it.
    escape(screen.getByRole('button', { name: 'Yes' }));
    expect(upper).toHaveBeenCalledTimes(2);
    expect(lower).not.toHaveBeenCalled();

    cleanup();
    const ends = vi.fn();
    render(
      <Saving name="Names" onClose={ends}>
        <input
          aria-label="Cell"
          onKeyDown={(event) => {
            event.preventDefault();
          }}
        />
      </Saving>,
    );
    escape(screen.getByLabelText('Cell'));
    expect(ends).not.toHaveBeenCalled();
    escape(screen.getByLabelText('Text of Names'));
    expect(ends).toHaveBeenCalledTimes(1);
  });

  it('is left to an input method, whose composition it drops, with the focus in it or nowhere', () => {
    const ends = vi.fn();
    render(<Saving name="Names" onClose={ends} />);
    for (const at of [screen.getByLabelText('Text of Names'), document.body]) {
      // The second is of a browser that ends the composition before it sends the key.
      for (const composed of [{ isComposing: true }, { keyCode: 229 }]) {
        expect(fireEvent.keyDown(at, { key: 'Escape', ...composed })).toBe(true);
      }
      expect(ends).not.toHaveBeenCalled();
    }
    escape(screen.getByLabelText('Text of Names'));
    expect(ends).toHaveBeenCalledTimes(1);
  });
});

describe('a modal dialog of a panel behind another tab (#573)', () => {
  /** A panel that the test shows and hides, as another tab does. */
  const hideable = (isVisible: boolean) => {
    const listeners = new Set<() => void>();
    const panel = {
      isVisible,
      onDidVisibilityChange: (changed: () => void) => {
        listeners.add(changed);
        return {
          dispose: () => {
            listeners.delete(changed);
          },
        };
      },
    } satisfies HideablePanel;
    const show = (visible: boolean) => {
      act(() => {
        panel.isVisible = visible;
        listeners.forEach((changed) => {
          changed();
        });
      });
    };
    return { panel, show };
  };
  const onClose = vi.fn();
  const inPanel = (panel: HideablePanel, open: boolean) => (
    <>
      <input aria-label="Elsewhere" />
      <PanelInSight panel={panel}>{open ? <TwoButtons onClose={onClose} /> : null}</PanelInSight>
    </>
  );
  const dialog = () => document.querySelector('dialog');
  const elsewhere = () => screen.getByLabelText('Elsewhere');

  it('opens once the panel is in sight, and gives the focus back to what had it then', () => {
    const { panel, show } = hideable(false);
    const { rerender } = render(inPanel(panel, true));
    expect(dialog()?.open).toBe(false);
    elsewhere().focus();
    show(true);
    expect(dialog()?.open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Second' }));
    rerender(inPanel(panel, false));
    expect(document.activeElement).toBe(elsewhere());
  });

  it('closes as the panel goes, without an answer, and opens again with it', () => {
    const { panel, show } = hideable(true);
    render(inPanel(panel, true));
    const closed = vi.fn();
    dialog()?.addEventListener('close', closed);
    show(false);
    expect(dialog()?.open).toBe(false);
    show(true);
    expect(dialog()?.open).toBe(true);
    expect(timesOpened()).toBe(2);
    expect(onClose).not.toHaveBeenCalled();
    // Nobody takes it for an answer either.
    expect(closed).not.toHaveBeenCalled();
  });

  it('gives the focus back to what had it when it opened first, also after it opened again', () => {
    const { panel, show } = hideable(true);
    const page = (open: boolean) => (
      <>
        <button type="button">Opener</button>
        {inPanel(panel, open)}
      </>
    );
    const { rerender } = render(page(false));
    screen.getByRole('button', { name: 'Opener' }).focus();
    rerender(page(true));
    show(false);
    elsewhere().focus();
    show(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Second' }));
    rerender(page(false));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Opener' }));
  });

  it('leaves the focus where the user went, as the panel goes and as the dialog ends behind the other tab', () => {
    const { panel, show } = hideable(true);
    const page = (open: boolean) => (
      <>
        <button type="button">Opener</button>
        {inPanel(panel, open)}
      </>
    );
    const { rerender } = render(page(false));
    screen.getByRole('button', { name: 'Opener' }).focus();
    rerender(page(true));
    elsewhere().focus();
    show(false);
    expect(document.activeElement).toBe(elsewhere());
    rerender(page(false));
    expect(document.activeElement).toBe(elsewhere());
  });

  /**
   * A dialog in a panel in sight, with a text typed in it and the focus on its first control. It goes on
   * when it is asked to end, as one that saves does; `asked` counts that.
   */
  const typedIn = () => {
    const { panel, show } = hideable(true);
    const asked = vi.fn();
    render(
      <>
        <input aria-label="Elsewhere" />
        <PanelInSight panel={panel}>
          <Saving name="Names" onClose={asked} />
        </PanelInSight>
      </>,
    );
    const field = screen.getByLabelText<HTMLInputElement>('Text of Names');
    fireEvent.change(field, { target: { value: 'typed' } });
    field.focus();
    const asItWas = (times: number) => {
      expect(opened('Names').open).toBe(true);
      expect(timesOpened()).toBe(times);
      expect(field.value).toBe('typed');
      expect(document.activeElement).toBe(field);
    };
    return { show, asked, asItWas, names: opened('Names') };
  };
  /** Lets the tasks run that the browser has, such as the one of a `close`. */
  const tasks = () =>
    act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve);
      });
    });

  it('has its text and the focus as they were when it is back, and was not asked to end', async () => {
    const { show, asked, asItWas } = typedIn();
    show(false);
    elsewhere().focus();
    await tasks();
    show(true);
    await tasks();
    asItWas(2);
    expect(asked).not.toHaveBeenCalled();
  });

  it('answers no Escape out of sight, which is for the page in front, and does once it is back', () => {
    const { show, asked } = typedIn();
    show(false);
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
    expect(asked).not.toHaveBeenCalled();
    show(true);
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('is shown again when the browser closes it after it came back (#595)', () => {
    const { show, asked, asItWas, names: dialogOfPanel } = typedIn();
    show(false);
    show(true);
    cancelled(dialogOfPanel);
    expect(asked).toHaveBeenCalledTimes(1);
    closed(dialogOfPanel);
    asItWas(3);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('takes no `close` of the time before its panel went for an answer (#595)', () => {
    const { show, asked, asItWas, names: dialogOfPanel } = typedIn();
    // The browser closed it, and the panel went before the `close` came, which came out of sight.
    dialogOfPanel.removeAttribute('open');
    show(false);
    closed(dialogOfPanel);
    expect(dialogOfPanel.open).toBe(false);
    show(true);
    asItWas(2);
    // And again, with the panel back before the `close` came.
    dialogOfPanel.removeAttribute('open');
    show(false);
    show(true);
    closed(dialogOfPanel);
    asItWas(3);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('a modal dialog of a panel that is moved (#573)', () => {
  const onClose = vi.fn();
  /** What the dialog Named answered, for the panels that ask beside the first one. */
  const onNamed = vi.fn();
  const components = {
    asking: ({ api }: IDockviewPanelProps) => (
      <PanelInSight panel={api}>
        <TwoButtons onClose={onClose} />
      </PanelInSight>
    ),
    named: ({ api }: IDockviewPanelProps) => (
      <PanelInSight panel={api}>
        <Saving name="Named" onClose={onNamed} />
      </PanelInSight>
    ),
    other: () => <input aria-label="Elsewhere" />,
  };
  /** The dock with a panel that asks, and another one as a tab in front of it or in an area beside it. */
  const openDock = async (direction: 'within' | 'right') => {
    let ready: DockviewApi | undefined;
    render(
      <DockviewReact
        components={components}
        onReady={({ api }) => {
          ready = api;
          api.addPanel({ id: 'asking', component: 'asking' });
          api.addPanel({
            id: 'other',
            component: 'other',
            position: { referencePanel: 'asking', direction },
          });
        }}
      />,
    );
    const api = await waitFor(() => {
      expect(document.querySelector('[aria-label="Elsewhere"]')).not.toBeNull();
      return ready;
    });
    const panel = (id: string) => {
      const found = api?.getPanel(id);
      if (found === undefined) {
        throw new Error(`No panel ${id}`);
      }
      return found;
    };
    return { api, panel };
  };
  /** The dialog is a modal one still: it was opened anew, with the focus in it and without an answer. */
  const openedAnew = async (times: number, focused = 'Second') => {
    await waitFor(() => {
      expect(timesOpened()).toBe(times);
    });
    expect(screen.getByRole<HTMLDialogElement>('dialog').open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: focused }));
    expect(onClose).not.toHaveBeenCalled();
  };

  it('is one again when the panel goes to an area of its own, and from there to another place', async () => {
    const { panel } = await openDock('within');
    expect(timesOpened()).toBe(0);
    const asking = panel('asking');
    act(() => {
      asking.api.setActive();
    });
    await openedAnew(1);
    act(() => {
      // As a drop of the tab at the edge of its area does.
      asking.api.moveTo({ group: asking.group, position: 'right' });
    });
    await openedAnew(2);
    act(() => {
      asking.api.moveTo({ group: panel('other').group, position: 'left' });
    });
    await openedAnew(3);
  });

  it('is one again when its area moves whole, or is split by another panel', async () => {
    const { api, panel } = await openDock('right');
    await openedAnew(1);
    act(() => {
      // Dockview tells of no change of being in sight for these.
      panel('asking').group.api.moveTo({ group: panel('other').group, position: 'bottom' });
    });
    await openedAnew(2);
    act(() => {
      api?.addPanel({
        id: 'third',
        component: 'other',
        position: { referencePanel: 'asking', direction: 'right' },
        inactive: true,
      });
    });
    await openedAnew(3);
  });

  it('has the focus where it was, and is shown again when the browser closes it at its new place (#595)', async () => {
    const { panel } = await openDock('right');
    await openedAnew(1);
    screen.getByRole('button', { name: 'First' }).focus();
    const element = screen.getByRole<HTMLDialogElement>('dialog');
    const move = (position: 'left' | 'bottom') => {
      act(() => {
        panel('asking').group.api.moveTo({ group: panel('other').group, position });
      });
    };
    move('bottom');
    await openedAnew(2, 'First');
    // The browser closes it, and the panel is moved before the `close` comes.
    element.removeAttribute('open');
    move('left');
    await openedAnew(3, 'First');
    closed(element);
    await openedAnew(3, 'First');
    cancelled(element);
    expect(onClose).toHaveBeenCalledTimes(1);
    closed(element);
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockClear();
    await openedAnew(4, 'First');
  });

  it('is on top of the dialog of another panel once it is opened anew, and is the one that is asked', async () => {
    const { api, panel } = await openDock('right');
    await openedAnew(1);
    const element = screen.getByRole<HTMLDialogElement>('dialog');
    act(() => {
      api?.addPanel({
        id: 'named',
        component: 'named',
        position: { referencePanel: 'other', direction: 'right' },
        inactive: true,
      });
    });
    const escape = () => {
      act(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      fireEvent.keyDown(document.body, { key: 'Escape' });
    };
    await waitFor(() => {
      expect(names()).toEqual([null, 'Named']);
    });
    escape();
    expect(onNamed).toHaveBeenCalledTimes(1);
    act(() => {
      panel('asking').group.api.moveTo({ group: panel('other').group, position: 'bottom' });
    });
    await waitFor(() => {
      expect(names()).toEqual([null, 'Named', null]);
    });
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
    // A request of the browser that it cannot prevent asks it too, and the one under it nothing.
    cancelled(element);
    closed(element);
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onNamed).toHaveBeenCalledTimes(1);
    onClose.mockClear();
  });
});
