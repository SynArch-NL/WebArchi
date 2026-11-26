// `New View` of the touch shell's view picker (touch-shell-plan §2.2, #174): an ArchiMate view with
// its viewpoint, or a sketch view, as the classic shell's New ▸ creates them (`model/treeCreate.ts`)
// in the model's folder of views, with the name typed or Archi's default name. The viewpoint is set
// at once on the new view (`setViewpoint`), as the classic shell sets it in the view's properties
// afterwards: Archi's New ArchiMate View has none.

import { defaultName, getAllViewpoints } from '@webarchi/core';
import { nameText } from '@webarchi/editing';
import { useEffect, useId, useMemo, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import { Choice } from './ObjectFields.tsx';

/** What `New View` asks for. */
export interface NewViewChoice {
  readonly viewType: 'ArchimateDiagramModel' | 'SketchModel';
  /** The name typed; empty for Archi's default name. */
  readonly name: string;
  /** The viewpoint of an ArchiMate view; empty for none. */
  readonly viewpoint: string;
}

export function NewView({
  open,
  onCreate,
  onClose,
}: {
  open: boolean;
  onCreate: (choice: NewViewChoice) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const [viewType, setViewType] = useState<NewViewChoice['viewType']>('ArchimateDiagramModel');
  const [name, setName] = useState('');
  const [viewpoint, setViewpoint] = useState('');
  useEffect(() => {
    if (open) {
      setViewType('ArchimateDiagramModel');
      setName('');
      setViewpoint('');
    }
  }, [open]);
  const viewpoints = useMemo(
    () => getAllViewpoints().map((each) => ({ value: each.id, label: each.name })),
    [],
  );
  const create = () => {
    onCreate({
      viewType,
      // One line, without what XML cannot hold, as every name of the touch shell.
      name: nameText(name).trim(),
      viewpoint: viewType === 'ArchimateDiagramModel' ? viewpoint : '',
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
          <div className={cls('pickerBody', 'objectBody')}>
            <div className={cls('segments')} role="group" aria-label={t('touch.views.kind')}>
              {(['ArchimateDiagramModel', 'SketchModel'] as const).map((each) => (
                <button
                  key={each}
                  type="button"
                  className={cls('segment')}
                  aria-pressed={viewType === each}
                  onClick={() => {
                    setViewType(each);
                  }}
                >
                  {each === 'ArchimateDiagramModel'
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
                value={name}
                placeholder={defaultName(viewType)}
                enterKeyHint="done"
                onChange={(event) => {
                  setName(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    create();
                  }
                }}
              />
            </div>
            {viewType === 'ArchimateDiagramModel' ? (
              <Choice
                label={t('touch.fields.viewpoint')}
                value={viewpoint}
                options={viewpoints}
                onChange={setViewpoint}
              />
            ) : null}
          </div>
          <div className={cls('objectActions', 'dialogActions')}>
            <button type="button" className={cls('action')} onClick={onClose}>
              {t('touch.views.cancel')}
            </button>
            <button type="button" className={cls('primary')} onClick={create}>
              {t('touch.views.create')}
            </button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
