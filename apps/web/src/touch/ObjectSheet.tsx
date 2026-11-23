// The sheet of an object of the model in the touch shell (touch-shell-plan §2.6, #173), as the
// search over the model, Browse, a relation, or `⋯` chose it: its details and fields
// (`ObjectDetails.tsx`), and what the classic shell's model tree does with it, through the same
// hooks (ADR-0020):
// - "Add to Current View" for an element while a view is open, and "Open View" for a view;
// - "Generate View For…" for an element (`views/generateView.tsx`);
// - "Move To…" (`MoveTo.tsx`), "Duplicate" for an element or a view, and "Delete from Model" with
//   the question and the impact that the classic shell shows (`model/removeAndDuplicate.tsx`);
// - a name, a relation, or a copy shows its own sheet.
// On a phone it covers the screen; on a wider screen it is a panel.

import { useQuery } from '@tanstack/react-query';
import type { TreeNode } from '@webarchi/app-api-client';
import { AppApiError } from '@webarchi/app-api-client';
import { useEffect, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { conceptQuery, folderQuery, useModel, viewQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { conceptTitle } from '../model/titles.ts';
import { useRenameSelection } from '../model/propertyEdits.ts';
import { canDelete, canDuplicate, useDelete, useDuplicate } from '../model/removeAndDuplicate.tsx';
import { canMove } from '../model/treeMove.ts';
import { useGenerateView } from '../views/generateView.tsx';
import { cls } from './classes.ts';
import { ConceptDetails, FolderDetails, ModelDetails, type ModelObject } from './ObjectDetails.tsx';
import { TextInput } from './ObjectFields.tsx';
import { MoveTo } from './MoveTo.tsx';

/**
 * The object as the model tree's hooks take it: they read its kind, its folder type, and its text,
 * which is its label here.
 */
function itemOf(object: ModelObject): TreeNode | undefined {
  if (object.kind === 'model') {
    return undefined;
  }
  return {
    id: object.id,
    kind: object.kind,
    type: object.type,
    label: object.label,
    name: object.label,
    text: object.label,
    ...(object.folderType === undefined ? {} : { folderType: object.folderType }),
  };
}

/** What the sheet hands to the shell. */
interface SheetActions {
  readonly modelId: string;
  readonly canEdit: boolean;
  /** Whether a view is open, to which an element can be added. */
  readonly viewOpen: boolean;
  readonly onClose: () => void;
  /** Closes the sheet of an object that left the model, if it still shows. */
  readonly onGone: (object: ModelObject) => void;
  /** Shows the sheet of another object, such as a relation. */
  readonly onChoose: (object: ModelObject) => void;
  /** A copy made by Duplicate, to show in place of its original's sheet. */
  readonly onCopied: (original: ModelObject, copy: ModelObject) => void;
  readonly onAddToView: (object: ModelObject) => void;
  /** Opens a view, also one just generated. */
  readonly onOpenView: (viewId: string) => void;
  /** The views that a delete took along or an undo removed, to leave the one that is open. */
  readonly onViewsGone: (viewIds: readonly string[]) => void;
}

export function ObjectSheet({
  object,
  ...actions
}: SheetActions & {
  /** The object shown; nothing while the sheet is closed. */
  readonly object: ModelObject | undefined;
}) {
  return (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={object !== undefined}
      isDismissable
      onOpenChange={(open) => {
        if (!open) {
          actions.onClose();
        }
      }}
    >
      <Modal className={cls('picker')}>
        <Dialog className={cls('pickerDialog')}>
          {object === undefined ? null : (
            // The questions and Move To… belong to the object shown: another object, or the
            // sheet closed, ends them, also one whose dry run is still being read.
            <SheetContent key={`${object.kind}:${object.id}`} object={object} {...actions} />
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function SheetContent({
  modelId,
  object,
  canEdit,
  viewOpen,
  onClose,
  onGone,
  onChoose,
  onCopied,
  onAddToView,
  onOpenView,
  onViewsGone,
}: SheetActions & { readonly object: ModelObject }) {
  const { t } = useTranslation();
  const [moving, setMoving] = useState<TreeNode | undefined>(undefined);
  const remove = useDelete({ modelId, closeViews: onViewsGone });
  const duplicate = useDuplicate({
    // Also on a redo, when the shell shows the copy only in place of its original's sheet.
    select: (ids) => {
      const [copy] = ids;
      if (copy !== undefined) {
        onCopied(object, {
          ...object,
          id: copy,
          label: `${object.label} ${t('workbench.tree.copySuffix')}`,
        });
      }
    },
    // A copied view shows in Browse and its sheet; it opens when it is chosen.
    openView: () => undefined,
    closeViews: onViewsGone,
  });
  const generate = useGenerateView({
    openView: (view) => {
      onOpenView(view.id);
    },
  });
  const item = itemOf(object);
  const read = useObjectRead(modelId, object);
  // An object that left the model closes its sheet.
  useEffect(() => {
    if (read.gone) {
      onGone(object);
    }
    // Once, when the read says so.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read.gone]);

  return (
    <>
      <div className={cls('pickerHead')}>
        <ClassIcon type={object.type} className={cls('sheetIcon')} />
        <Heading slot="title" className={cls('pickerTitle')}>
          {read.title}
        </Heading>
        <button
          type="button"
          className={cls('barButton')}
          aria-label={t('touch.object.close')}
          onClick={onClose}
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className={cls('objectActions')} role="toolbar" aria-label={object.label}>
        {object.kind === 'view' ? (
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              onOpenView(object.id);
            }}
          >
            {t('touch.object.openView')}
          </button>
        ) : null}
        {canEdit && viewOpen && object.kind === 'element' ? (
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              onAddToView(object);
            }}
          >
            {t('touch.object.addToView')}
          </button>
        ) : null}
        {canEdit && object.kind === 'element' ? (
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              generate.start([object]);
            }}
          >
            {t('touch.object.generateView')}
          </button>
        ) : null}
        {canEdit && item !== undefined && canMove(item) ? (
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              setMoving(item);
            }}
          >
            {t('touch.object.moveTo')}
          </button>
        ) : null}
        {canEdit && item !== undefined && canDuplicate(item) ? (
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              duplicate([item]);
            }}
          >
            {t('touch.object.duplicate')}
          </button>
        ) : null}
        {canEdit && item !== undefined && canDelete(item) ? (
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              remove.start([item], () => {
                onGone(object);
              });
            }}
          >
            {t('touch.edit.deleteFromModel')}
          </button>
        ) : null}
      </div>
      <div className={cls('pickerBody', 'objectBody')}>
        <Details
          modelId={modelId}
          object={object}
          canEdit={canEdit}
          onChoose={onChoose}
          onOpenView={onOpenView}
        />
      </div>
      {/* The questions of a delete and of Generate View are native dialogs: inside the sheet,
          which leaves the rest of the page inert while it is open. */}
      {remove.dialog}
      {generate.dialog}
      <MoveTo
        modelId={modelId}
        item={moving}
        onClose={() => {
          setMoving(undefined);
        }}
      />
    </>
  );
}

/**
 * The object as its details read it: its title, so that a rename shows in it, or the one it was
 * chosen with until it is read; and whether it left the model, as an undo of its creation or a
 * delete by someone else makes it go. The reads are those of the details, which ask for nothing
 * more.
 */
function useObjectRead(
  modelId: string,
  object: ModelObject,
): { readonly title: string; readonly gone: boolean } {
  const concept = useQuery({
    ...conceptQuery(modelId, object.id),
    enabled: object.kind === 'element' || object.kind === 'relationship',
  });
  const folder = useQuery({
    ...folderQuery(modelId, object.id),
    enabled: object.kind === 'folder',
  });
  const view = useQuery({ ...viewQuery(modelId, object.id), enabled: object.kind === 'view' });
  const model = useModel(modelId);
  const missing = (error: Error | null) => error instanceof AppApiError && error.status === 404;
  switch (object.kind) {
    case 'model':
      return { title: model.data?.name ?? object.label, gone: false };
    case 'folder':
      return {
        title: folder.data?.folder.label ?? object.label,
        gone: missing(folder.error),
      };
    case 'view': {
      const name = view.data?.view.name;
      return {
        title: typeof name === 'string' && name !== '' ? name : object.label,
        gone: missing(view.error),
      };
    }
    default:
      return {
        title: concept.data === undefined ? object.label : conceptTitle(concept.data),
        gone: missing(concept.error),
      };
  }
}

function Details({
  modelId,
  object,
  canEdit,
  onChoose,
  onOpenView,
}: {
  modelId: string;
  object: ModelObject;
  canEdit: boolean;
  onChoose: (object: ModelObject) => void;
  onOpenView: (viewId: string) => void;
}) {
  switch (object.kind) {
    case 'model':
      return <ModelDetails modelId={modelId} canEdit={canEdit} />;
    case 'folder':
      return <FolderDetails modelId={modelId} folderId={object.id} canEdit={canEdit} />;
    case 'element':
    case 'relationship':
      return (
        <ConceptDetails
          modelId={modelId}
          conceptId={object.id}
          canEdit={canEdit}
          onChoose={onChoose}
          onOpenView={onOpenView}
        />
      );
    case 'view':
      return <ViewName modelId={modelId} viewId={object.id} type={object.type} canEdit={canEdit} />;
  }
}

/** A view's name, which renames it; the view's other properties come with T6. */
function ViewName({
  modelId,
  viewId,
  type,
  canEdit,
}: {
  modelId: string;
  viewId: string;
  type: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const content = useQuery(viewQuery(modelId, viewId));
  const rename = useRenameSelection({
    modelId,
    selection: [{ id: viewId, kind: 'view', type, label: '' }],
    canEdit,
  });
  if (content.isError) {
    return (
      <p role="alert" className={cls('error')}>
        {t('touch.details.failed', { message: content.error.message })}
      </p>
    );
  }
  if (!content.isSuccess) {
    return (
      <p role="status" className={cls('muted')}>
        {t('touch.details.loading')}
      </p>
    );
  }
  const name = content.data.view.name;
  return (
    <TextInput
      label={t('touch.fields.name')}
      value={typeof name === 'string' ? name : ''}
      version={content.data.version}
      readOnly={!canEdit}
      onCommit={rename}
    />
  );
}
