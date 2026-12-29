// @vitest-environment happy-dom

// The Cancel of every modal dialog of the web (#595): Escape in it, and the `cancel` that the browser
// or back in the touch shell sends it, each do what its component says that Cancel does. What the hook
// `useModalDialog` makes of the two is in `modalDialog.test.tsx`; this is about what each component
// gives it. The table has to name every caller of the hook, which is the one way that a modal dialog
// opens (a lint rule refuses `showModal()` elsewhere), so a new dialog without its row fails here.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessDialog } from '../src/access/AccessDialog.tsx';
import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
import { FontDialog } from '../src/dialog/FontDialog.tsx';
import { ImageGalleryDialog } from '../src/dialog/ImageGalleryDialog.tsx';
import { PropertiesManager } from '../src/dialog/PropertiesManager.tsx';
import { SpecializationsManager } from '../src/dialog/SpecializationsManager.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { ChangePasswordDialog } from '../src/session/ChangePasswordDialog.tsx';
import { NewModelFromTemplateDialog } from '../src/templates/NewModelFromTemplateDialog.tsx';
import { TemplateManagerDialog } from '../src/templates/TemplateManagerDialog.tsx';
import { LinkAttemptDialog } from '../src/users/AttemptsPanel.tsx';
import { IdentitiesDialog } from '../src/users/IdentitiesDialog.tsx';
import { SetPasswordDialog } from '../src/users/SetPasswordDialog.tsx';
import { UserDialog } from '../src/users/UserDialog.tsx';
import { ShownPasswordDialog } from '../src/users/usersScreen.tsx';
import type { FirstRead } from '../src/UntilRead.tsx';
import { AddMultipleDialog } from '../src/workbench/properties/PropertiesTab.tsx';
import { MODEL_ID } from './fixtures/archisurance.ts';
import { ISSUER } from './fixtures/sso.ts';
import { milaRecord } from './fixtures/users.ts';
import { GENERATED_PASSWORD } from './mocks/adminHandlers.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
beforeEach(() => {
  // What the dialogs read and the fixtures do not hold: a model and a library without any of it.
  const empty = () => HttpResponse.json({ items: [] });
  server.use(
    http.get('*/api/models/:modelId/images', empty),
    http.get('*/api/models/:modelId/profiles', empty),
    http.get('*/api/models/:modelId/property-key-usage', empty),
    http.get('*/api/templates', empty),
  );
});
afterEach(async () => {
  await readsSettled();
  cleanup();
});

const nothing = () => undefined;
const ATTEMPT = { issuer: ISSUER, subject: 'sub-new', at: '2026-11-12T10:15:00.000Z' };
const FONT = { name: 'Arial', height: 9, bold: false, italic: false, colour: '#000000' };

/** A dialog that edits a model, within the editing of that model. */
const editing = (dialog: ReactElement) => (
  <EditingProvider modelId={MODEL_ID} canEdit>
    {dialog}
  </EditingProvider>
);

/** A read that is answered. */
const readOf = <Data extends object>(data: Data): FirstRead<Data> => ({
  data,
  error: null,
  fetchStatus: 'idle',
  refetch: nothing,
});

/** The modal dialogs of each file, by their components, with the Cancel that a test gives them. */
const DIALOGS: Record<string, Record<string, (cancel: () => void) => ReactElement>> = {
  'access/AccessDialog.tsx': {
    AccessDialog: (cancel) => <AccessDialog modelId={MODEL_ID} name="A model" onClose={cancel} />,
  },
  'dialog/ConfirmDialog.tsx': {
    ConfirmDialog: (cancel) => (
      <ConfirmDialog title="Delete" question="Sure?" onConfirm={nothing} onCancel={cancel} />
    ),
  },
  'dialog/FontDialog.tsx': {
    FontDialog: (cancel) => <FontDialog font={FONT} onChoose={nothing} onCancel={cancel} />,
  },
  'dialog/ImageGalleryDialog.tsx': {
    ImageGalleryDialog: (cancel) =>
      editing(
        <ImageGalleryDialog
          modelId={MODEL_ID}
          current={null}
          onChoose={nothing}
          onCancel={cancel}
        />,
      ),
  },
  'dialog/PropertiesManager.tsx': {
    PropertiesManager: (cancel) =>
      editing(<PropertiesManager modelId={MODEL_ID} onClose={cancel} />),
  },
  'dialog/SpecializationsManager.tsx': {
    SpecializationsManager: (cancel) =>
      editing(
        <SpecializationsManager modelId={MODEL_ID} conceptType="BusinessActor" onClose={cancel} />,
      ),
  },
  'session/ChangePasswordDialog.tsx': {
    ChangePasswordDialog: (cancel) => <ChangePasswordDialog forced={false} onClose={cancel} />,
  },
  'templates/NewModelFromTemplateDialog.tsx': {
    NewModelFromTemplateDialog: (cancel) => (
      <NewModelFromTemplateDialog
        busy={false}
        onCreate={nothing}
        onOpenFile={nothing}
        onManage={nothing}
        onCancel={cancel}
      />
    ),
  },
  'templates/TemplateManagerDialog.tsx': {
    TemplateManagerDialog: (cancel) => <TemplateManagerDialog onClose={cancel} />,
  },
  'users/AttemptsPanel.tsx': {
    LinkAttemptDialog: (cancel) => (
      <LinkAttemptDialog
        read={readOf({})}
        attempt={ATTEMPT}
        users={[milaRecord]}
        onClose={cancel}
        onLinked={nothing}
      />
    ),
  },
  'users/IdentitiesDialog.tsx': {
    IdentitiesDialog: (cancel) => (
      <IdentitiesDialog user={milaRecord} providerName="Provider" onClose={cancel} />
    ),
  },
  'users/SetPasswordDialog.tsx': {
    SetPasswordDialog: (cancel) => (
      <SetPasswordDialog user={milaRecord} onClose={cancel} onSet={nothing} />
    ),
  },
  'users/UserDialog.tsx': {
    UserDialog: (cancel) => <UserDialog onClose={cancel} />,
  },
  'users/usersScreen.tsx': {
    ShownPasswordDialog: (cancel) => (
      <ShownPasswordDialog name="Mila Jansen" password={GENERATED_PASSWORD} onClose={cancel} />
    ),
  },
  'workbench/properties/PropertiesTab.tsx': {
    AddMultipleDialog: (cancel) => (
      <AddMultipleDialog read={readOf({ keys: ['a', 'b'] })} onAdd={nothing} onCancel={cancel} />
    ),
  },
};

/** Escape in the dialog, and the browser's `cancel` on it: whether the page prevented each. */
const WAYS: Record<string, (dialog: HTMLElement) => boolean> = {
  Escape: (dialog) => !fireEvent.keyDown(dialog, { key: 'Escape' }),
  'a `cancel`': (dialog) => !fireEvent(dialog, new Event('cancel', { cancelable: true })),
};

describe('the Cancel of a modal dialog (#595)', () => {
  const cases = Object.values(DIALOGS)
    .flatMap((each) => Object.entries(each))
    .flatMap(([name, shown]) =>
      Object.entries(WAYS).map(([way, ask]) => ({ name, way, shown, ask })),
    );

  it.each(cases)('$name: $way does it once', ({ shown, ask }) => {
    const cancel = vi.fn();
    renderWithProviders(shown(cancel));
    expect(ask(screen.getByRole('dialog'))).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each(Object.entries(WAYS))(
    'does nothing in the forced change of a password, which has no way out, at %s',
    (_, ask) => {
      const close = vi.fn();
      renderWithProviders(<ChangePasswordDialog forced onClose={close} />);
      expect(ask(screen.getByRole('dialog'))).toBe(true);
      expect(close).not.toHaveBeenCalled();
    },
  );

  it('is tested above for every dialog that the web opens', () => {
    const src = join(import.meta.dirname, '../src');
    const opened = (readdirSync(src, { recursive: true }) as string[])
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /\.tsx?$/.test(file) && file !== 'dialog/useModalDialog.ts')
      .map((file) => [
        file,
        readFileSync(join(src, file), 'utf8').split('useModalDialog(').length - 1,
      ])
      .filter(([, calls]) => calls !== 0);
    expect(Object.fromEntries(opened)).toEqual(
      Object.fromEntries(
        Object.entries(DIALOGS).map(([file, each]) => [file, Object.keys(each).length]),
      ),
    );
  });
});
