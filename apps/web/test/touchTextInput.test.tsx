// @vitest-environment happy-dom

// A field of the touch shell that takes the focus when it shows (`selected`), such as the name of a
// new model, whose sheet shows after the model's reads (#262): it takes the focus, with its text
// chosen, unless a field elsewhere took the focus while it waited.

import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { TextInput } from '../src/touch/ObjectFields.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

useFixtureServer();

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

/** Shows the field, in a sheet of the details, as the name of a new model shows. */
const showNamed = () =>
  renderWithProviders(
    <EditingProvider modelId={fixtures.MODEL_ID} canEdit>
      <aside aria-label="Details">
        <TextInput
          label="Name"
          value="New Model"
          version="v1"
          selected
          onCommit={() => undefined}
        />
      </aside>
    </EditingProvider>,
  );

describe('a field that takes the focus when it shows', () => {
  it('takes it with its text chosen', () => {
    showNamed();
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'New Model'.length]);
  });

  it('leaves a field elsewhere that took the focus while it waited to show', () => {
    const elsewhere = document.createElement('input');
    elsewhere.setAttribute('aria-label', 'Search the Model');
    document.body.append(elsewhere);
    act(() => {
      elsewhere.focus();
    });
    showNamed();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('takes it from a button, such as the one that asked for it', () => {
    const button = document.createElement('button');
    button.textContent = 'New Empty Model';
    document.body.append(button);
    act(() => {
      button.focus();
    });
    showNamed();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
  });
});
