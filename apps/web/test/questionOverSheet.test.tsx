// @vitest-environment happy-dom

// A question that comes over an open sheet, popover, or menu of the touch shell (#618). React Aria
// closes these at a press outside them, and a popover also when the focus leaves it; a modal
// `<dialog>` over them is no such place. So one press answers the question, and what lies under it
// is there afterwards, with what was typed and the focus. Escape and back answer the question alone.
// The dialogs have this from `useModalDialog`, so one question stands for them all. The questions of
// `⊕` are sheets of React Aria themselves, which know what is on top. The GUI flows of
// `touch-shell-questions.spec.ts` press in a browser.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { Dialog, Modal, ModalOverlay, Popover } from 'react-aria-components';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { startI18n } from '../src/i18n/index.ts';
import { BackLayersProvider } from '../src/shells/backLayers.tsx';
import { BackLayer } from '../src/touch/BackLayer.tsx';
import { ExistingChoice } from '../src/touch/RelationshipChoice.tsx';
import { useBrowserDialogs } from './browserDialogs.ts';

startI18n();
useBrowserDialogs();
afterEach(cleanup);

/** A sheet as those of the touch shell are, with a field. */
function Sheet({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <ModalOverlay data-testid="backdrop" isOpen={open} isDismissable onOpenChange={setOpen}>
      <Modal>
        <BackLayer />
        <Dialog aria-label="Sheet">
          <input aria-label="Name" />
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/** The sheet with a popover over it. */
function PopoverOverSheet() {
  const [open, setOpen] = useState(true);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Sheet>
      <span ref={setAnchor} />
      <Popover
        aria-label="Popover"
        triggerRef={{ current: anchor }}
        isOpen={open && anchor !== null}
        onOpenChange={setOpen}
      >
        <button type="button">Choice</button>
      </Popover>
    </Sheet>
  );
}

/**
 * What lies under the question, and the question once a read is done. The question is drawn in the body,
 * as happy-dom takes a modal dialog in a part of the page that is inert for inert too, and keeps the
 * focus out of it. In a browser a modal dialog is not.
 */
function Screen({
  asked,
  question,
  children,
}: {
  asked: boolean;
  question: ReactNode;
  children: ReactNode;
}) {
  return (
    <BackLayersProvider>
      {children}
      {asked ? createPortal(question, document.body) : null}
    </BackLayersProvider>
  );
}

/** Shows what lies under the question; answers what lets the question come. */
function show(under: ReactNode, question: ReactNode): () => void {
  const at = (asked: boolean) => (
    <Screen asked={asked} question={question}>
      {under}
    </Screen>
  );
  const { rerender } = render(at(false));
  return () => {
    rerender(at(true));
  };
}

/** A question that goes with its answer. */
function Question({ onAnswer }: { onAnswer: (answer: 'yes' | 'no') => void }) {
  const [open, setOpen] = useState(true);
  const answer = (given: 'yes' | 'no') => {
    setOpen(false);
    onAnswer(given);
  };
  return open ? (
    <ConfirmDialog
      title="Delete"
      question="Sure?"
      onConfirm={() => {
        answer('yes');
      }}
      onCancel={() => {
        answer('no');
      }}
    />
  ) : null;
}

/** One press, with the events of a browser. */
function press(target: Element, pointerType = 'touch') {
  fireEvent.pointerDown(target, { button: 0, pointerType });
  fireEvent.pointerUp(target, { button: 0, pointerType });
  fireEvent.click(target, { button: 0 });
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
const sheet = () => screen.queryByRole('dialog', { name: 'Sheet' });
const question = () => screen.queryByRole('dialog', { name: 'Delete' });
const button = (name: string) => screen.getByRole('button', { name });

/** Types in the sheet, whose field then has the focus as the question comes. */
function type() {
  act(() => {
    field().focus();
  });
  fireEvent.change(field(), { target: { value: 'Typed' } });
}

/** The browser's back, with its `popstate` once the move is made. */
async function back() {
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });
}

describe('a question over a sheet of the touch shell (#618)', () => {
  it.each(['touch', 'mouse', 'pen'])(
    'is answered by one press of a %s, and leaves the sheet with what was typed and the focus',
    (pointerType) => {
      const answered = vi.fn();
      const ask = show(<Sheet />, <Question onAnswer={answered} />);
      type();
      ask();
      press(button('Yes'), pointerType);
      expect(answered.mock.calls).toEqual([['yes']]);
      expect(question()).toBeNull();
      expect(sheet()).not.toBeNull();
      expect(field().value).toBe('Typed');
      expect(document.activeElement).toBe(field());
      // A press outside the sheet closes it once nothing lies over it.
      press(screen.getByTestId('backdrop'), pointerType);
      expect(sheet()).toBeNull();
    },
  );

  it('is not answered by a press beside its buttons, which leaves the sheet too', () => {
    const answered = vi.fn();
    const ask = show(<Sheet />, <Question onAnswer={answered} />);
    ask();
    press(screen.getByText('Sure?'));
    // Its backdrop: the target of such a press is the dialog itself.
    press(screen.getByRole('dialog', { name: 'Delete' }));
    expect(answered).not.toHaveBeenCalled();
    expect(question()).not.toBeNull();
    expect(sheet()).not.toBeNull();
  });

  it('is what Escape and back answer, and the sheet is next', async () => {
    const answered = vi.fn();
    const ask = show(<Sheet />, <Question onAnswer={answered} />);
    type();
    ask();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(answered.mock.calls).toEqual([['no']]);
    expect(sheet()).not.toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(sheet()).toBeNull();

    cleanup();
    const askAgain = show(<Sheet />, <Question onAnswer={answered} />);
    askAgain();
    await back();
    expect(answered.mock.calls).toEqual([['no'], ['no']]);
    expect(question()).toBeNull();
    expect(sheet()).not.toBeNull();
    await back();
    expect(sheet()).toBeNull();
  });

  it('leaves a popover over the sheet too, with the focus where it was', () => {
    const answered = vi.fn();
    const ask = show(<PopoverOverSheet />, <Question onAnswer={answered} />);
    act(() => {
      button('Choice').focus();
    });
    ask();
    press(button('Yes'));
    expect(answered.mock.calls).toEqual([['yes']]);
    expect(document.activeElement).toBe(button('Choice'));
    expect(sheet()).not.toBeNull();
  });

  it("is answered by one press as a sheet of React Aria's too: Archi's New Connection question", () => {
    const chosen = vi.fn();
    const ask = show(
      <Sheet />,
      <ExistingChoice
        type="AssignmentRelationship"
        source="Client"
        target="Insurant"
        relationships={[{ id: 'r1', label: 'Assignment relation' }]}
        onChoose={chosen}
      />,
    );
    type();
    ask();
    press(button('Reference Assignment relation'));
    expect(chosen.mock.calls).toEqual([['r1']]);
    expect(
      screen.getByRole<HTMLInputElement>('textbox', { name: 'Name', hidden: true }).value,
    ).toBe('Typed');
  });
});
