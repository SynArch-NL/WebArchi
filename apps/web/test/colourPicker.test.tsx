// @vitest-environment happy-dom

// The colour picker behind a swatch, which both shells share (#305): what it reports, and what it
// shows around an edit that is refused, taken back, or made while another choice is under way. The
// swatches of each shell are in appearance.test.tsx, touchStyle.test.tsx, and touchTools.test.tsx.

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { EditingProvider, useEditingActions } from '../src/editing/EditingContext.tsx';
import { NO_COLOUR, useColourPicker } from '../src/model/colourPicker.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
});

const STORED = '#ff8080';

/** A swatch of a stored colour that no read changes, and the edits of the model. */
function Swatch({ onColour }: { onColour: (colour: string) => void }) {
  const { run, undo } = useEditingActions();
  const edit = () =>
    run('Colour', {
      type: 'rename',
      target: { kind: 'concept', id: '1337' },
      name: 'Client',
      expected: 'v-1',
    });
  const picker = useColourPicker(STORED, (colour) => {
    onColour(colour);
    void edit();
  });
  return (
    <>
      <input ref={picker} type="color" aria-label="Colour" defaultValue={NO_COLOUR} />
      <button type="button" onClick={() => void edit()}>
        Edit
      </button>
      <button type="button" onClick={() => void undo()}>
        Undo
      </button>
    </>
  );
}

/** Shows the swatch; the operations are answered with a result, or with a refusal. */
function showSwatch(refused: boolean) {
  const chosen: string[] = [];
  let sent = 0;
  server.use(
    http.post('*/api/models/:modelId/operations', () => {
      sent += 1;
      return refused
        ? HttpResponse.json(recorded.fixedFolderError, { status: 400 })
        : HttpResponse.json(recorded.renameResult);
    }),
  );
  renderWithProviders(
    <EditingProvider modelId={fixtures.MODEL_ID} canEdit>
      <Swatch
        onColour={(colour) => {
          chosen.push(colour);
        }}
      />
    </EditingProvider>,
  );
  const picker = screen.getByLabelText<HTMLInputElement>('Colour');
  return {
    chosen,
    picker,
    sent: () => sent,
    /** The picker moves over a colour while it is open. */
    move: (colour: string) => {
      picker.value = colour;
      picker.dispatchEvent(new Event('input', { bubbles: true }));
    },
    /** The picker closes, and reports its choice. */
    close: () => {
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    },
  };
}

describe('the colour picker behind a swatch', () => {
  it('reports the choice when it closes, and only another colour', async () => {
    const { picker, chosen, move, close, sent } = showSwatch(false);
    expect(picker.value).toBe(STORED);
    move('#111111');
    move('#222222');
    expect(chosen).toEqual([]);
    close();
    expect(chosen).toEqual(['#222222']);
    move(STORED);
    close();
    expect(chosen).toEqual(['#222222']);
    await waitFor(() => {
      expect(sent()).toBe(1);
    });
  });

  it('shows the stored colour again after a refusal that reads nothing again', async () => {
    const { picker, move, close, sent } = showSwatch(true);
    move('#222222');
    close();
    await waitFor(() => {
      expect(sent()).toBe(1);
      expect(picker.value).toBe(STORED);
    });
  });

  it('shows the stored colour again when the edit is undone before a read brought it', async () => {
    const { picker, move, close, sent } = showSwatch(false);
    move('#222222');
    close();
    await waitFor(() => {
      expect(sent()).toBe(1);
    });
    expect(picker.value).toBe('#222222');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(sent()).toBe(2);
      expect(picker.value).toBe(STORED);
    });
  });

  it('keeps a choice under way when another edit is refused meanwhile', async () => {
    const { picker, chosen, move, close, sent } = showSwatch(true);
    move('#222222');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => {
      expect(sent()).toBe(1);
    });
    // The notice of the refusal is out once the edit has ended.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(picker.value).toBe('#222222');
    close();
    expect(chosen).toEqual(['#222222']);
    await waitFor(() => {
      expect(sent()).toBe(2);
    });
  });
});
