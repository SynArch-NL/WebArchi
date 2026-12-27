// @vitest-environment happy-dom

// What every modal dialog gets from `useModalDialog`, the one way that a dialog opens in both shells
// (#305): the focus on its first control when it opens, and back on what opened it when it closes. And
// what the question and the font dialog take the focus with. A dialog that the browser closes, although
// its component goes on, is shown again as it was; one with nothing under way ends as its Cancel does
// (#595). And Escape, which the hook answers so that it does not come to that. The browser is
// imitated here, step by step; the GUI flow of `templates.spec.ts` presses Escape in a real one.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { useModalDialog } from '../src/dialog/useModalDialog.ts';
import { startI18n } from '../src/i18n/index.ts';
import { ChangePasswordDialog } from '../src/session/ChangePasswordDialog.tsx';
import { renderWithProviders } from './render.tsx';

startI18n();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function TwoButtons({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const second = useRef<HTMLButtonElement>(null);
  useModalDialog(dialog, second);
  return (
    <dialog ref={dialog}>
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

  it('asks for a font with the focus on its name, whose text is chosen to type over it', () => {
    const font = { name: 'Arial', height: 9, bold: false, italic: false, colour: '#000000' };
    render(<FontDialog font={font} onChoose={nothing} onCancel={nothing} />);
    const name = screen.getByLabelText<HTMLInputElement>('Font:');
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, font.name.length]);
  });
});

/** A dialog as those of the web are: it answers every `cancel`, and waits while it saves. */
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
  const dialog = useRef<HTMLDialogElement>(null);
  useModalDialog(dialog);
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) {
          onClose();
        }
      }}
    >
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
    const shown: string[] = [];
    for (const dialog of [lower, upper]) {
      const showModal = dialog.showModal.bind(dialog);
      vi.spyOn(dialog, 'showModal').mockImplementation(() => {
        shown.push(dialog.getAttribute('aria-label') ?? '');
        showModal();
      });
    }
    cancelled(upper);
    cancelled(lower);
    closed(upper);
    closed(lower);
    expect(lowerEnds).not.toHaveBeenCalled();
    expect([lower.open, upper.open]).toEqual([true, true]);
    expect(shown).toEqual(['Lower', 'Upper']);
  });

  it('leaves alone the `cancel` of a file input in it, which is none of the dialog', () => {
    render(
      <Saving name="Names" saving onClose={nothing}>
        <input type="file" aria-label="File" />
      </Saving>,
    );
    const dialog = opened('Names');
    fireEvent(screen.getByLabelText('File'), new Event('cancel', { bubbles: true }));
    expect(dialog.open).toBe(true);
  });

  it('is there again as the forced change of a password, which has no way out', () => {
    renderWithProviders(<ChangePasswordDialog forced onClose={nothing} />);
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    cancelled(dialog);
    closed(dialog);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(screen.getByLabelText('Current password'));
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
});
