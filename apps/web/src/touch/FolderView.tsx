// The folder view of the touch shell, as a sheet of its own from its button in the bar (#191): the
// model tree's folders (`Browse.tsx`), with the folder chooser of `Move To…` over it (`MoveTo.tsx`).
// What its rows' handles drag beside it goes where the open model says (`outside`, #194).
// A sheet that it opens, such as an object's, comes over it, which stays as it was beneath it. On a
// phone it covers the screen; on a wider screen it is a panel.

import type { TreeNode } from '@webarchi/app-api-client';
import { useRef, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import type { NewId } from '../model/treeActions.ts';
import type { CreateIn } from '../model/treeCreate.ts';
import { BackLayer } from './BackLayer.tsx';
import { Browse, type OutsideDrop } from './Browse.tsx';
import { cls } from './classes.ts';
import { MoveTo } from './MoveTo.tsx';

export function FolderView({
  modelId,
  open,
  canEdit,
  onClose,
  onChoose,
  onNew,
  outside,
  reveal,
  viewpoint,
}: {
  modelId: string;
  open: boolean;
  canEdit: boolean;
  onClose: () => void;
  /** A concept or a view chosen; `details` asks for the sheet of a folder or a view. */
  onChoose: (node: TreeNode, details: boolean) => void;
  /** Creates a folder or an element in a folder, with the name of what it creates. */
  onNew: (what: NewId, folder: CreateIn, label: string) => void;
  /** What a drop beside the folder view does: into the open view, or a view generated. */
  outside?: OutsideDrop | undefined;
  /** Objects to show at their folder, with their rows marked (Show in Model, #200). */
  reveal?: readonly string[] | undefined;
  /** The viewpoint of the open view, outside which concepts are grey (#179). */
  viewpoint?: string | undefined;
}) {
  const { t } = useTranslation();
  const [moving, setMoving] = useState<TreeNode | undefined>(undefined);
  /** The folder view's panel: what a drag takes beside it goes to `outside`. */
  const panel = useRef<HTMLElement>(null);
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
        <Dialog ref={panel} className={cls('pickerDialog')}>
          <div className={cls('pickerHead')}>
            <Heading slot="title" className={cls('pickerTitle')}>
              {t('touch.browse.title')}
            </Heading>
            <button
              type="button"
              className={cls('barButton')}
              aria-label={t('touch.browse.close')}
              onClick={onClose}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
          <div className={cls('pickerBody')}>
            <Browse
              modelId={modelId}
              canEdit={canEdit}
              onChoose={onChoose}
              onNew={onNew}
              onMoveTo={setMoving}
              outside={outside}
              panel={panel}
              reveal={reveal}
              viewpoint={viewpoint}
            />
          </div>
          <MoveTo
            modelId={modelId}
            item={moving}
            onClose={() => {
              setMoving(undefined);
            }}
          />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
