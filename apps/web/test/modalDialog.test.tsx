// @vitest-environment happy-dom

// What every modal dialog gets from `useModalDialog`, the one way that a dialog opens in both shells
// (#305): the focus on its first control when it opens, and back on what opened it when it closes. And
// what the question and the font dialog take the focus with.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { useModalDialog } from '../src/dialog/useModalDialog.ts';
import { startI18n } from '../src/i18n/index.ts';
import { PanelInSight, type HideablePanel } from '../src/shells/inSight.tsx';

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
    show(false);
    expect(dialog()?.open).toBe(false);
    show(true);
    expect(dialog()?.open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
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
});
