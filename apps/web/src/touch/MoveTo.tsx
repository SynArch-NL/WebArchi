// Move To… in the touch shell (touch-shell-plan §2.7, #173): instead of Cut and Paste or a drag onto
// a folder in the classic shell's model tree, the folders of the object's top-level folder, one
// level at a time, and "Move Here" for the folder shown. The rules are the model tree's
// (`model/treeMove.ts`, Archi's TreeModelViewerDragDropHandler): an object stays within its
// top-level folder, a folder goes neither into itself nor into a folder below it, and an object
// that is in the folder already stays where it is.

import { useQuery } from '@tanstack/react-query';
import type { TreeNode } from '@webarchi/app-api-client';
import { useEffect, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { folderQuery, treePathQuery, treeQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { NotReadAgain } from '../KeptContent.tsx';
import { canGoInto, parentOf, useMove, type Placed } from '../model/treeMove.ts';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';

export function MoveTo({
  modelId,
  item,
  onClose,
}: {
  modelId: string;
  /** The object to move; nothing while the chooser is closed. */
  item: TreeNode | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={item !== undefined}
      isDismissable
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <Modal className={cls('picker')}>
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          {item === undefined ? null : (
            <>
              <div className={cls('pickerHead')}>
                <Heading slot="title" className={cls('pickerTitle')}>
                  {t('touch.move.title', { name: item.text })}
                </Heading>
                <button
                  type="button"
                  className={cls('barButton')}
                  aria-label={t('touch.move.cancel')}
                  onClick={onClose}
                >
                  <span aria-hidden="true">✕</span>
                </button>
              </div>
              <Folders key={item.id} modelId={modelId} item={item} onDone={onClose} />
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function Folders({
  modelId,
  item,
  onDone,
}: {
  modelId: string;
  item: TreeNode;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const move = useMove({ modelId });
  const where = useQuery(treePathQuery(modelId, item.id));
  const tree = useQuery(treeQuery(modelId));
  /** The folders opened, from the top-level folder down. */
  const [trail, setTrail] = useState<readonly TreeNode[]>([]);
  const top = tree.data?.items.find((each) => each.id === where.data?.path[0]);
  // The chooser starts at the object's top-level folder.
  useEffect(() => {
    if (top !== undefined) {
      setTrail((shown) => (shown.length === 0 ? [top] : shown));
    }
  }, [top]);
  const folder = trail.at(-1);
  const inside = useQuery({
    ...folderQuery(modelId, folder?.id ?? ''),
    enabled: folder !== undefined,
  });
  const { failed, unanswered } = panelReads(where, tree, inside);
  if (failed !== undefined) {
    return (
      <p role="alert" className={cls('error', 'pickerNote')}>
        {t('touch.move.failed', { message: failed.message })}
      </p>
    );
  }
  if (where.data === undefined || folder === undefined) {
    return (
      <p role="status" className={cls('muted', 'pickerNote')}>
        {t('touch.browse.loading')}
      </p>
    );
  }
  const object: Placed = { item, ancestors: where.data.path };
  const placedOf = (each: TreeNode, above: readonly TreeNode[]): Placed => ({
    item: each,
    ancestors: above.map((shown) => shown.id),
  });
  const here = placedOf(folder, trail.slice(0, -1));
  const allowed = canGoInto(object, here) && parentOf(object) !== folder.id;
  const subfolders = (inside.data?.items ?? []).filter((each) => each.kind === 'folder');
  return (
    <>
      <nav className={cls('crumbs')} aria-label={t('touch.browse.path')}>
        {trail.map((each, index) => (
          <span key={each.id} className={cls('crumbItem')}>
            {index === 0 ? null : <span aria-hidden="true">›</span>}
            <button
              type="button"
              className={cls('crumb')}
              aria-current={index === trail.length - 1 ? 'page' : undefined}
              onClick={() => {
                setTrail(trail.slice(0, index + 1));
              }}
            >
              {each.label}
            </button>
          </span>
        ))}
      </nav>
      <div className={cls('pickerBody')}>
        {inside.data === undefined ? (
          <p role="status" className={cls('muted', 'pickerNote')}>
            {t('touch.browse.loading')}
          </p>
        ) : subfolders.length === 0 ? (
          <p className={cls('muted', 'pickerNote')}>{t('touch.move.noFolders')}</p>
        ) : (
          <ul className={cls('rows')} aria-label={folder.label}>
            {subfolders.map((each) => (
              <li key={each.id}>
                <button
                  type="button"
                  className={cls('row')}
                  // A folder does not go into itself, nor show what is below it.
                  disabled={each.id === item.id}
                  onClick={() => {
                    setTrail([...trail, each]);
                  }}
                >
                  <ClassIcon type={each.type} className={cls('listIcon')} />
                  <span className={cls('rowText')}>{each.text}</span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <NotReadAgain unanswered={unanswered} />
      </div>
      <div className={cls('objectActions', 'dialogActions')}>
        <button
          type="button"
          className={cls('primary')}
          disabled={!allowed || unanswered.length > 0}
          onClick={() => {
            move([object], here);
            onDone();
          }}
        >
          {t('touch.move.here', { name: folder.label })}
        </button>
      </div>
    </>
  );
}
