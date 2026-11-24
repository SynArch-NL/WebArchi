// Browse, beside the search over the model in the touch shell (touch-shell-plan §2.6, #173): the
// model tree's folders, one level at a time, as rows for a finger, with the path above them to go
// back. A concept that no view shows is in italics, as in the classic shell's tree (Archi's
// TreeModelViewer). A folder opens; a concept shows its sheet; a view opens. The `⋯` of a folder or
// a view shows its sheet, which renames, moves, duplicates, and deletes it (`ObjectSheet.tsx`).
// `New` in a folder creates a folder, or an element of the folder's layer or one of its
// specializations, as the classic shell's New ▸ (`model/treeActions.ts`); a view is created in the
// view picker (T6).

import { useQuery } from '@tanstack/react-query';
import type { TreeNode } from '@webarchi/app-api-client';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { folderQuery, treeQuery, useModel } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { menuProfiles } from '../model/profiles.ts';
import { newEntries, type NewId } from '../model/treeActions.ts';
import type { CreateIn } from '../model/treeCreate.ts';
import { cls } from './classes.ts';
import { PointMenu, type MenuEntry } from './PointMenu.tsx';

export function Browse({
  modelId,
  canEdit,
  onChoose,
  onNew,
}: {
  modelId: string;
  canEdit: boolean;
  /** A concept or a view chosen; `details` asks for the sheet of a folder or a view. */
  onChoose: (node: TreeNode, details: boolean) => void;
  /** Creates a folder or an element in a folder, with the name of what it creates. */
  onNew: (what: NewId, folder: CreateIn, label: string) => void;
}) {
  const { t } = useTranslation();
  /** The folders opened, from a top-level folder down. */
  const [path, setPath] = useState<readonly TreeNode[]>([]);
  const [newAt, setNewAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const folder = path.at(-1);
  const top = useQuery({ ...treeQuery(modelId), enabled: folder === undefined });
  const inside = useQuery({
    ...folderQuery(modelId, folder?.id ?? ''),
    enabled: folder !== undefined,
  });
  const model = useModel(modelId);
  const read = folder === undefined ? top : inside;
  const items: readonly TreeNode[] | undefined = read.data?.items;
  const topType = path[0]?.folderType;
  // New ▸ of the folder's layer, without the views, which the view picker creates.
  const entries = useMemo((): MenuEntry[] => {
    if (topType === undefined) {
      return [];
    }
    const shared = newEntries(
      { topType, profiles: menuProfiles(modelId, model.data?.profiles) },
      t,
    );
    let separated = false;
    return shared.flatMap((entry): MenuEntry[] => {
      if (entry.kind === 'separator') {
        separated = true;
        return [];
      }
      if (entry.kind !== 'action' || entry.id.startsWith('new:view:')) {
        return [];
      }
      const shown: MenuEntry = {
        id: entry.id,
        label: entry.label,
        ...(entry.icon === undefined ? {} : { icon: entry.icon }),
        ...(separated ? { separated: true } : {}),
      };
      separated = false;
      return [shown];
    });
  }, [topType, modelId, model.data?.profiles, t]);

  return (
    <div className={cls('browse')}>
      <div className={cls('browseHead')}>
        <nav className={cls('crumbs')} aria-label={t('touch.browse.path')}>
          <button
            type="button"
            className={cls('crumb')}
            aria-current={folder === undefined ? 'page' : undefined}
            onClick={() => {
              setPath([]);
            }}
          >
            {t('touch.browse.model')}
          </button>
          {path.map((each, index) => (
            <span key={each.id} className={cls('crumbItem')}>
              <span aria-hidden="true">›</span>
              <button
                type="button"
                className={cls('crumb')}
                aria-current={index === path.length - 1 ? 'page' : undefined}
                onClick={() => {
                  setPath(path.slice(0, index + 1));
                }}
              >
                {each.label}
              </button>
            </span>
          ))}
        </nav>
        {canEdit && folder !== undefined && entries.length > 0 ? (
          <button
            type="button"
            className={cls('action')}
            aria-haspopup="menu"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setNewAt({ x: box.left, y: box.bottom });
            }}
          >
            {t('touch.browse.new')}
          </button>
        ) : null}
      </div>
      {read.isError ? (
        <p role="alert" className={cls('error', 'pickerNote')}>
          {t('touch.browse.failed', { message: read.error.message })}
        </p>
      ) : items === undefined ? (
        <p role="status" className={cls('muted', 'pickerNote')}>
          {t('touch.browse.loading')}
        </p>
      ) : items.length === 0 ? (
        <p className={cls('muted', 'pickerNote')}>{t('touch.browse.empty')}</p>
      ) : (
        <ul
          className={cls('rows')}
          aria-label={folder === undefined ? t('touch.browse.model') : folder.label}
        >
          {items.map((item) => (
            <li key={item.id} className={cls('pickRow')}>
              <button
                type="button"
                className={cls('row', item.usedInViews === false ? 'unused' : undefined)}
                onClick={() => {
                  if (item.kind === 'folder') {
                    setPath([...path, item]);
                  } else {
                    onChoose(item, false);
                  }
                }}
              >
                <ClassIcon type={item.type} className={cls('listIcon')} />
                <span className={cls('rowText')}>{item.text}</span>
                {item.kind === 'folder' ? <span aria-hidden="true">›</span> : null}
              </button>
              {item.kind === 'folder' || item.kind === 'view' ? (
                <button
                  type="button"
                  className={cls('barButton')}
                  aria-label={t('touch.browse.details', { name: item.text })}
                  onClick={() => {
                    onChoose(item, true);
                  }}
                >
                  <span aria-hidden="true">⋯</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <PointMenu
        at={newAt}
        label={t('touch.browse.new')}
        entries={entries}
        onAction={(id) => {
          if (folder !== undefined) {
            const label = entries.find((entry) => entry.id === id)?.label ?? '';
            onNew(
              id as NewId,
              { id: folder.id, path: path.slice(0, -1).map((each) => each.id) },
              label,
            );
          }
        }}
        onClose={() => {
          setNewAt(undefined);
        }}
      />
    </div>
  );
}
