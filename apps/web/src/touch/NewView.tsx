// `New View` of the touch shell's view picker (touch-shell-plan §2.2, #174): an ArchiMate view with
// its viewpoint, or a sketch view, as the classic shell's New ▸ creates them (`model/treeCreate.ts`)
// in the model's folder of views, with the name typed or Archi's default name. The view is created
// with its viewpoint, as one edit that one Undo takes back (#307); the classic shell sets it in the
// view's properties afterwards, as Archi's New ArchiMate View has none. While the folders of the model
// are still being read, the sheet waits for them with what was asked for (`createWhenRead.ts`, #598).
// While the views of the picker that opened it could not be read again, no view is created
// (`KeptContent.tsx`, #596).

import { defaultName, getAllViewpoints } from '@webarchi/core';
import { nameText } from '@webarchi/editing';
import { useEffect, useId, useMemo, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { NotReadAgain, useKept } from '../KeptContent.tsx';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import { useCreateWhenRead } from './createWhenRead.ts';
import { Choice } from './ObjectFields.tsx';

/** What `New View` asks for. */
export interface NewViewChoice {
  readonly viewType: 'ArchimateDiagramModel' | 'SketchModel';
  /** The name typed; empty for Archi's default name. */
  readonly name: string;
  /** The viewpoint of an ArchiMate view; empty for none. */
  readonly viewpoint: string;
}

const NOTHING_CHOSEN: NewViewChoice = {
  viewType: 'ArchimateDiagramModel',
  name: '',
  viewpoint: '',
};

export function NewView({
  modelId,
  foldersRead,
  open,
  onCreate,
  onClose,
}: {
  modelId: string;
  /** Whether the model's folders are read, into which `onCreate` puts the view. */
  foldersRead: boolean;
  open: boolean;
  /** Creates the view and closes the sheet, or answers why it cannot. */
  onCreate: (choice: NewViewChoice) => string | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState(NOTHING_CHOSEN);
  useEffect(() => {
    if (open) {
      setChoice(NOTHING_CHOSEN);
    }
  }, [open]);
  const kept = useKept();
  const { ask, waiting, refused } = useCreateWhenRead({
    modelId,
    ready: foldersRead && !kept,
    open,
    create: onCreate,
    notRead: (message) => t('touch.views.notCreated', { message }),
  });
  const create = () => {
    if (kept) {
      return;
    }
    ask({
      viewType: choice.viewType,
      // One line, without what XML cannot hold, as every name of the touch shell.
      name: nameText(choice.name).trim(),
      viewpoint: choice.viewType === 'ArchimateDiagramModel' ? choice.viewpoint : '',
    });
  };
  return (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={open}
      isDismissable
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <Modal className={cls('picker')}>
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          <div className={cls('pickerHead')}>
            <Heading slot="title" className={cls('pickerTitle')}>
              {t('touch.views.newTitle')}
            </Heading>
            <button
              type="button"
              className={cls('barButton')}
              aria-label={t('touch.views.cancel')}
              onClick={onClose}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <NewViewFields
            choice={choice}
            waits={waiting !== undefined}
            onChange={setChoice}
            onEnter={create}
          />
          {waiting === undefined ? null : (
            <p role="status" className={cls('muted', 'pickerNote')}>
              {t('touch.views.waiting')}
            </p>
          )}
          {refused === undefined ? null : (
            <p role="alert" className={cls('error', 'pickerNote')}>
              {refused}
            </p>
          )}
          <NotReadAgain dialog />
          <div className={cls('objectActions', 'dialogActions')}>
            <button type="button" className={cls('action')} onClick={onClose}>
              {t('touch.views.cancel')}
            </button>
            <button type="button" className={cls('primary')} disabled={kept} onClick={create}>
              {t('touch.views.create')}
            </button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

/** The kind, the name, and the viewpoint of the new view, which keep what was asked for while it waits. */
function NewViewFields({
  choice,
  waits,
  onChange,
  onEnter,
}: {
  choice: NewViewChoice;
  waits: boolean;
  onChange: (choice: NewViewChoice) => void;
  onEnter: () => void;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const viewpoints = useMemo(
    () => getAllViewpoints().map((each) => ({ value: each.id, label: each.name })),
    [],
  );
  return (
    <div className={cls('pickerBody', 'objectBody')}>
      <div className={cls('segments')} role="group" aria-label={t('touch.views.kind')}>
        {(['ArchimateDiagramModel', 'SketchModel'] as const).map((viewType) => (
          <button
            key={viewType}
            type="button"
            className={cls('segment')}
            aria-pressed={choice.viewType === viewType}
            disabled={waits}
            onClick={() => {
              onChange({ ...choice, viewType });
            }}
          >
            {viewType === 'ArchimateDiagramModel'
              ? t('workbench.tree.newArchimateView')
              : t('workbench.tree.newSketch')}
          </button>
        ))}
      </div>
      <div className={cls('field')}>
        <label className={cls('fieldLabel')} htmlFor={nameId}>
          {t('touch.fields.name')}
        </label>
        <input
          id={nameId}
          className={cls('input')}
          value={choice.name}
          placeholder={defaultName(choice.viewType)}
          enterKeyHint="done"
          // Not disabled, which would take the focus, and Escape with it, from the sheet.
          readOnly={waits}
          onChange={(event) => {
            onChange({ ...choice, name: event.currentTarget.value });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onEnter();
            }
          }}
        />
      </div>
      {choice.viewType === 'ArchimateDiagramModel' ? (
        <Choice
          label={t('touch.fields.viewpoint')}
          value={choice.viewpoint}
          options={viewpoints}
          disabled={waits}
          onChange={(viewpoint) => {
            onChange({ ...choice, viewpoint });
          }}
        />
      ) : null}
    </div>
  );
}
