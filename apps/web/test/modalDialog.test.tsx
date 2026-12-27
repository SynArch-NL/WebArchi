// @vitest-environment happy-dom

// What every modal dialog gets from `useModalDialog`, the one way that a dialog opens in both shells
// (#305): the focus on its first control when it opens, and back on what opened it when it closes. And
// what the question and the font dialog take the focus with.

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DockviewReact, type DockviewApi, type IDockviewPanelProps } from 'dockview-react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { useModalDialog } from '../src/dialog/useModalDialog.ts';
import { startI18n } from '../src/i18n/index.ts';
import { PanelInSight, type HideablePanel } from '../src/shells/inSight.tsx';
import { useBrowserDialogs } from './browserDialogs.ts';

startI18n();
const { opened } = useBrowserDialogs();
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
    const closed = vi.fn();
    dialog()?.addEventListener('close', closed);
    show(false);
    expect(dialog()?.open).toBe(false);
    show(true);
    expect(dialog()?.open).toBe(true);
    expect(opened()).toBe(2);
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
});

describe('a modal dialog of a panel that is moved (#573)', () => {
  const onClose = vi.fn();
  const components = {
    asking: ({ api }: IDockviewPanelProps) => (
      <PanelInSight panel={api}>
        <TwoButtons onClose={onClose} />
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
  const openedAnew = async (times: number) => {
    await waitFor(() => {
      expect(opened()).toBe(times);
    });
    expect(screen.getByRole<HTMLDialogElement>('dialog').open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Second' }));
    expect(onClose).not.toHaveBeenCalled();
  };

  it('is one again when the panel goes to an area of its own, and from there to another place', async () => {
    const { panel } = await openDock('within');
    expect(opened()).toBe(0);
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
});
