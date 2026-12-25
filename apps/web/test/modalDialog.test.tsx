// @vitest-environment happy-dom

// What every modal dialog gets from `useModalDialog`, the one way that a dialog opens in both shells
// (#305): the focus on its first control when it opens, and back on what opened it when it closes. And
// what the question and the font dialog take the focus with.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { useModalDialog } from '../src/dialog/useModalDialog.ts';
import { startI18n } from '../src/i18n/index.ts';

startI18n();
afterEach(() => {
  cleanup();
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
