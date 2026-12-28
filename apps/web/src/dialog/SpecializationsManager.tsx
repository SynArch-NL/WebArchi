// The Specializations Manager of Archi (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/tools/ProfilesManagerDialog.java), rebuilt with the rules of `core`
// (profiles.ts):
// - a working copy of the model's specializations, sorted by name, in a table of Name, Restricted
//   To, and Instances (empty when no concept has it);
// - a name is taken when it differs only in case or no other specialization of the type has it, and
//   refused without a message otherwise; the type of one in use does not change; a type without
//   images takes the image away;
// - New makes "Specialization N" of the default type and edits its name; Delete asks first; Image...
//   chooses or removes the image of the selected rows that can have one, shown in the preview, which
//   a double click also lets choose;
// - OK applies every change as one "Change Specializations" (the app-api's compound of
//   createProfile, setProfile, and deleteProfile, with the addImage of a new image first), against
//   the specializations that the manager read when it opened, once every image chosen is read and
//   its path known; Cancel changes nothing, so its gallery has no Delete;
// - a row is selected by a click, or when the focus comes into it by the keyboard.

import { useQuery } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import {
  canChangeProfileType,
  canHaveProfileImage,
  canRenameProfile,
  compareLabels,
  createArchiId,
  defaultName,
  equalsIgnoreCase,
  newProfileName,
  PROFILE_CONCEPT_TYPES,
} from '@webarchi/core';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { laterFailures, panelReads } from '../api/panelReads.ts';
import { imageUrl, profilesQuery, useModel } from '../api/queries.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { ImageGalleryDialog } from './ImageGalleryDialog.tsx';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { imageEdit, imageSource, type AddImage } from '../editing/imageChoice.ts';
import { ClassIcon } from '../icons.tsx';
import { KeptControls, NotReadAgain } from '../KeptContent.tsx';
import { MenuButton } from '../menu/MenuButton.tsx';
import dialogStyles from './ConfirmDialog.module.css';
import styles from './Managers.module.css';
import { useModalDialog } from './useModalDialog.ts';

type Single = Extract<Operation, { type: 'compound' }>['operations'][number];

/** A specialization of the working copy, and what the model holds of it. */
interface Row {
  readonly id: string;
  readonly name: string;
  readonly conceptType: string;
  readonly imagePath?: string;
  readonly usage: number;
  /** The stored specialization; none for a new one. */
  readonly stored?: {
    readonly name: string;
    readonly conceptType: string;
    readonly imagePath?: string;
    readonly version: string;
  };
}

/** The types of the Restricted To column, by their names. */
const TYPES = PROFILE_CONCEPT_TYPES.map((type) => ({ type, name: defaultName(type) }));

/** Whether a row's name or type changes. */
function renames(row: Row): boolean {
  return (
    row.stored !== undefined &&
    (row.name !== row.stored.name || row.conceptType !== row.stored.conceptType)
  );
}

/**
 * The rows whose changes come first: a row takes the name and type that another changed row has
 * until it changes, so it waits for that row (the app-api checks every step of a compound). Rows
 * that wait for each other, as when two swap their names, stay in their order, which the app-api
 * refuses.
 */
function inChangeOrder(rows: readonly Row[]): Row[] {
  const waitsFor = (row: Row, other: Row) =>
    other !== row &&
    other.stored !== undefined &&
    renames(other) &&
    row.conceptType === other.stored.conceptType &&
    equalsIgnoreCase(row.name, other.stored.name);
  const ordered: Row[] = [];
  let rest = [...rows];
  while (rest.length > 0) {
    const free = rest.filter((row) => !rest.some((other) => waitsFor(row, other)));
    const next = free.length > 0 ? free : rest;
    ordered.push(...next);
    rest = rest.filter((row) => !next.includes(row));
  }
  return ordered;
}

/** The edits that turn the model's specializations into the working copy, in one compound. */
export function managerOperations(
  rows: readonly Row[],
  stored: readonly { readonly id: string; readonly version: string }[],
  newImages: ReadonlyMap<string, AddImage>,
): Single[] {
  const kept = new Set(rows.map((row) => row.id));
  const deletes: Single[] = stored
    .filter((profile) => !kept.has(profile.id))
    .map((profile) => ({
      type: 'deleteProfile',
      target: { kind: 'profile', id: profile.id },
      expected: profile.version,
    }));
  const changes: Single[] = inChangeOrder(rows).flatMap((row): Single[] => {
    if (row.stored === undefined) {
      return [];
    }
    const name = row.name !== row.stored.name;
    const type = row.conceptType !== row.stored.conceptType;
    const image = row.imagePath !== row.stored.imagePath;
    return name || type || image
      ? [
          {
            type: 'setProfile',
            target: { kind: 'profile', id: row.id },
            ...(name ? { name: row.name } : {}),
            ...(type ? { conceptType: row.conceptType } : {}),
            ...(image ? { imagePath: row.imagePath ?? null } : {}),
            expected: row.stored.version,
          },
        ]
      : [];
  });
  const creates: Single[] = rows
    .filter((row) => row.stored === undefined)
    .map((row) => ({
      type: 'createProfile',
      id: row.id,
      name: row.name,
      conceptType: row.conceptType,
      ...(row.imagePath === undefined ? {} : { imagePath: row.imagePath }),
    }));
  // The new images that the result shows, added first; the deletes come before the changes and
  // the new ones, so that a name or an image that a deleted specialization held is free.
  const shown = new Set(
    rows.flatMap((row) => (row.imagePath === undefined ? [] : [row.imagePath])),
  );
  const adds: Single[] = [...newImages].filter(([path]) => shown.has(path)).map(([, add]) => add);
  return [...adds, ...deletes, ...changes, ...creates];
}

export function SpecializationsManager({
  modelId,
  conceptType,
  onClose,
}: {
  modelId: string;
  /** The type of a new specialization (setDefaultClass). */
  conceptType: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { run, report, dryRun } = useEditingActions();
  const model = useModel(modelId);
  // The working copy starts from a read made when the manager opens, not from an older one.
  const read = useQuery({ ...profilesQuery(modelId), refetchOnMount: 'always' });
  const { failed, unanswered } = panelReads(read);
  // Also after a 403 or a 404, which shows in place of the table that OK would send.
  const later = laterFailures(read);
  const kept = later.length > 0;
  const modal = useModalDialog(onClose);
  const titleId = useId();
  const [rows, setRows] = useState<Row[] | undefined>(undefined);
  // The stored specializations of the read that the working copy starts from, for the deletes.
  const [stored, setStored] = useState<readonly { id: string; version: string }[]>([]);
  const pointer = useRef(false);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [focusName, setFocusName] = useState<string | undefined>(undefined);
  const [newImages, setNewImages] = useState<ReadonlyMap<string, AddImage>>(new Map());
  const [gallery, setGallery] = useState(false);
  // The images chosen whose file is still read or whose path a dry run still tells: OK waits.
  const [choosing, setChoosing] = useState(0);
  const [asking, setAsking] = useState(false);
  const c = (key: string, values?: Record<string, string>) =>
    (t as unknown as (key: string, values?: Record<string, string>) => string)(
      `managers.specializations.${key}`,
      values,
    );

  // The working copy, made once from the model's specializations, sorted by name.
  useEffect(() => {
    if (rows === undefined && read.isSuccess && read.isFetchedAfterMount) {
      setStored(read.data.items.map(({ id, version }) => ({ id, version })));
      setRows(
        [...read.data.items]
          .sort((a, b) => compareLabels(a.name, b.name))
          .map((item) => ({
            id: item.id,
            name: item.name,
            conceptType: item.conceptType,
            ...(item.imagePath === undefined ? {} : { imagePath: item.imagePath }),
            usage: item.usage,
            stored: {
              name: item.name,
              conceptType: item.conceptType,
              ...(item.imagePath === undefined ? {} : { imagePath: item.imagePath }),
              version: item.version,
            },
          })),
      );
    }
  }, [rows, read.data, read.isSuccess, read.isFetchedAfterMount]);

  const all = rows ?? [];
  const chosen = all.filter((row) => selected.includes(row.id));
  const canChoose =
    !kept && chosen.length > 0 && chosen.every((row) => canHaveProfileImage(row.conceptType));
  const canRemove = !kept && chosen.some((row) => row.imagePath !== undefined);
  const [first] = chosen;
  const update = (id: string, change: (row: Row) => Row) => {
    setRows((current) => current?.map((row) => (row.id === id ? change(row) : row)));
  };
  const select = (id: string, add: boolean) => {
    setSelected((current) =>
      add
        ? current.includes(id)
          ? current.filter((each) => each !== id)
          : [...current, id]
        : [id],
    );
  };
  const addNew = () => {
    const name = newProfileName(all, conceptType);
    const id = createArchiId();
    setRows([...all, { id, name, conceptType, usage: 0 }]);
    setSelected([id]);
    setFocusName(id);
  };
  const setImage = (path: string | undefined) => {
    setRows((current) =>
      current?.map((row) =>
        selected.includes(row.id) && (path === undefined || canHaveProfileImage(row.conceptType))
          ? withImage(row, path)
          : row,
      ),
    );
  };
  const previewOf = (path: string): string => {
    const add = newImages.get(path);
    return add === undefined ? imageUrl(modelId, path) : imageSource(add);
  };
  const apply = () => {
    if (choosing > 0) {
      return;
    }
    const operations = managerOperations(all, stored, newImages);
    onClose();
    const [only] = operations;
    if (operations.length === 1 && only !== undefined) {
      void run(c('label'), only);
    } else if (operations.length > 1) {
      void run(c('label'), { type: 'compound', operations });
    }
  };

  return (
    <dialog
      {...modal}
      className={`${dialogStyles.dialog ?? ''} ${dialogStyles.wide ?? ''}`}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className={dialogStyles.title}>
        {c('title')}
      </h2>
      <p className={dialogStyles.question}>{c('message', { model: model.data?.name ?? '' })}</p>
      {/* Without the read of its opening, what was read before that is no start for the rows. */}
      {read.isError && (rows === undefined || failed !== undefined) ? (
        <p role="alert">{c('failed')}</p>
      ) : rows === undefined ? (
        <p>{c('loading')}</p>
      ) : (
        <div className={styles.manager}>
          <div className={styles.tableFrame}>
            <table className={styles.table} aria-label={c('title')}>
              <thead>
                <tr>
                  <th aria-label={c('icon')} />
                  <th>{c('name')}</th>
                  <th>{c('restrictedTo')}</th>
                  <th>{c('instances')}</th>
                </tr>
              </thead>
              <tbody>
                {all.map((row) => (
                  <tr
                    key={row.id}
                    aria-selected={selected.includes(row.id)}
                    className={styles.row}
                    onMouseDown={() => {
                      pointer.current = true;
                    }}
                    onFocus={() => {
                      if (!pointer.current && !selected.includes(row.id)) {
                        setSelected([row.id]);
                      }
                      pointer.current = false;
                    }}
                    onClick={(event) => {
                      pointer.current = false;
                      select(row.id, event.ctrlKey || event.metaKey);
                    }}
                  >
                    <td>
                      <ClassIcon type={row.conceptType} />
                    </td>
                    <td>
                      <input
                        key={`${row.id}:${row.name}`}
                        className={styles.cell}
                        aria-label={c('nameOf', { name: row.name })}
                        defaultValue={row.name}
                        readOnly={kept}
                        autoFocus={focusName === row.id}
                        onFocus={(event) => {
                          if (focusName === row.id) {
                            event.currentTarget.select();
                            setFocusName(undefined);
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            event.currentTarget.blur();
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            event.currentTarget.value = row.name;
                            event.currentTarget.blur();
                          }
                        }}
                        onBlur={(event) => {
                          const name = event.currentTarget.value;
                          if (name !== row.name && canRenameProfile(all, row, name)) {
                            update(row.id, (each) => ({ ...each, name }));
                          } else {
                            event.currentTarget.value = row.name;
                          }
                        }}
                      />
                    </td>
                    <td>
                      <select
                        className={styles.cell}
                        aria-label={c('typeOf', { name: row.name })}
                        value={row.conceptType}
                        // The type of a specialization in use stays (TypeCellEditingSupport).
                        disabled={kept || row.usage > 0}
                        onChange={(event) => {
                          const type = event.currentTarget.value;
                          if (canChangeProfileType(all, row, type, row.usage > 0)) {
                            update(row.id, (each) =>
                              canHaveProfileImage(type)
                                ? { ...each, conceptType: type }
                                : withImage({ ...each, conceptType: type }, undefined),
                            );
                          }
                        }}
                      >
                        {/* An imported specialization may have no concept type. */}
                        {row.conceptType === '' ? <option value="" /> : null}
                        {TYPES.map(({ type, name }) => (
                          <option key={type} value={type}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={styles.count}>{row.usage === 0 ? '' : String(row.usage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.side}>
            <button type="button" className={dialogStyles.button} disabled={kept} onClick={addNew}>
              {c('new')}
            </button>
            <button
              type="button"
              className={dialogStyles.button}
              disabled={kept || chosen.length === 0}
              onClick={() => {
                setAsking(true);
              }}
            >
              {c('delete')}
            </button>
            <span className={styles.imageButton}>
              {c('image')}
              <MenuButton
                label={c('imageMenu')}
                entries={[
                  { kind: 'action', id: 'choose', label: c('chooseImage'), disabled: !canChoose },
                  { kind: 'action', id: 'remove', label: c('removeImage'), disabled: !canRemove },
                ]}
                onChoose={(id) => {
                  if (id === 'choose') {
                    setGallery(true);
                  } else {
                    setImage(undefined);
                  }
                }}
              />
            </span>
            <span
              className={styles.preview}
              role="img"
              aria-label={c('preview')}
              onDoubleClick={() => {
                if (canChoose) {
                  setGallery(true);
                }
              }}
            >
              {first?.imagePath === undefined ? null : (
                <img src={previewOf(first.imagePath)} alt="" draggable={false} />
              )}
            </span>
          </div>
        </div>
      )}
      {rows === undefined ? null : <NotReadAgain dialog unanswered={unanswered} />}
      <div className={dialogStyles.buttons}>
        <button
          type="button"
          className={dialogStyles.button}
          disabled={kept || rows === undefined || choosing > 0}
          onClick={apply}
        >
          {c('ok')}
        </button>
        <button type="button" className={dialogStyles.button} onClick={onClose}>
          {c('cancel')}
        </button>
      </div>
      {/* The question and the gallery change the table, so they wait with it (#596). */}
      <KeptControls unanswered={later}>
        {asking ? (
          <ConfirmDialog
            title={c('deleteTitle')}
            question={c('deleteQuestion')}
            confirmLabel={c('yes')}
            cancelLabel={c('no')}
            onConfirm={() => {
              setAsking(false);
              setRows((current) => current?.filter((row) => !selected.includes(row.id)));
              setSelected([]);
            }}
            onCancel={() => {
              setAsking(false);
            }}
          />
        ) : null}
        {gallery ? (
          <ImageGalleryDialog
            modelId={modelId}
            current={first?.imagePath ?? null}
            deletable={false}
            onCancel={() => {
              setGallery(false);
            }}
            onChoose={(choice) => {
              setGallery(false);
              setChoosing((count) => count + 1);
              void imageEdit(dryRun, choice)
                .then(
                  ({ path, add }) => {
                    // The same bytes chosen again keep the path of the new image that has them.
                    const same =
                      add === undefined
                        ? undefined
                        : [...newImages].find(([, each]) => each.data === add.data)?.[0];
                    if (add !== undefined && same === undefined) {
                      setNewImages((current) => new Map([...current, [path, add]]));
                    }
                    setImage(same ?? path);
                  },
                  (error: unknown) => {
                    report(c('chooseImage'), error);
                  },
                )
                .finally(() => {
                  setChoosing((count) => count - 1);
                });
            }}
          />
        ) : null}
      </KeptControls>
    </dialog>
  );
}

/** A row with another image, or none. */
function withImage(row: Row, path: string | undefined): Row {
  const copy: { -readonly [Key in keyof Row]: Row[Key] } = { ...row };
  delete copy.imagePath;
  return path === undefined ? copy : { ...copy, imagePath: path };
}
