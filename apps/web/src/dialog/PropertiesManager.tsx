// The Properties Manager of Archi (archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/propertysections/UserPropertiesManagerDialog.java):
// - every key of the model's user properties with how many properties have it, sorted without
//   case, in a table of Property, New Name (in red when it differs), and # Used;
// - Rename edits the New Name of the first selected row; Delete takes the selected keys away at
//   once, without a question; nothing is validated, so a key renamed to one that exists merges
//   with it;
// - OK, enabled once something changed, applies the renames and deletes as one "Change
//   Properties" (the app-api's changePropertyKeys, each property decided by the key it had);
//   Cancel changes nothing; Escape in a New Name gives it back the name it had before the edit;
// - a row is selected by a click, or when the focus comes into it by the keyboard.
// The model's metadata entries are no user properties in WebArchi (the refinement of iteration 15).

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDialogBackLayer } from '../shells/backLayers.tsx';
import { propertyKeyUsageQuery, useModel } from '../api/queries.ts';
import dialogStyles from './ConfirmDialog.module.css';
import { useEditingActions } from '../editing/EditingContext.tsx';
import styles from './Managers.module.css';

interface KeyRow {
  readonly key: string;
  readonly newName: string;
  readonly count: number;
}

/** The change of keys that the rows ask for, or none when they ask for nothing. */
export function keyChange(
  rows: readonly KeyRow[],
  deleted: readonly string[],
):
  | {
      readonly renames: { readonly key: string; readonly newKey: string }[];
      readonly deletes: readonly string[];
    }
  | undefined {
  const renames = rows
    .filter((row) => row.newName !== row.key)
    .map((row) => ({ key: row.key, newKey: row.newName }));
  return renames.length === 0 && deleted.length === 0 ? undefined : { renames, deletes: deleted };
}

export function PropertiesManager({ modelId, onClose }: { modelId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  const model = useModel(modelId);
  // The table starts from a read made when the manager opens, not from an older one.
  const read = useQuery({ ...propertyKeyUsageQuery(modelId), refetchOnMount: 'always' });
  const dialog = useRef<HTMLDialogElement>(null);
  useDialogBackLayer(dialog);
  const titleId = useId();
  const [rows, setRows] = useState<KeyRow[] | undefined>(undefined);
  const [deleted, setDeleted] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const pointer = useRef(false);
  // The New Name of the row being edited, as it was when the edit began.
  const editStart = useRef('');
  const c = (key: string, values?: Record<string, string>) =>
    (t as unknown as (key: string, values?: Record<string, string>) => string)(
      `managers.properties.${key}`,
      values,
    );

  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    // The focus goes back to what opened the manager when it closes, as in the other dialogs.
    const opener = document.activeElement;
    if (!element.open) {
      if (typeof element.showModal === 'function') {
        element.showModal();
      } else {
        element.setAttribute('open', '');
      }
    }
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  useEffect(() => {
    if (rows === undefined && read.data !== undefined && read.isFetchedAfterMount) {
      setRows(read.data.items.map(({ key, count }) => ({ key, newName: key, count })));
    }
  }, [rows, read.data, read.isFetchedAfterMount]);

  const all = rows ?? [];
  const change = keyChange(all, deleted);
  const select = (key: string, add: boolean) => {
    setSelected((current) =>
      add
        ? current.includes(key)
          ? current.filter((each) => each !== key)
          : [...current, key]
        : [key],
    );
  };
  const apply = () => {
    onClose();
    if (change !== undefined) {
      void run(c('label'), {
        type: 'changePropertyKeys',
        renames: change.renames,
        deletes: [...change.deletes],
      });
    }
  };

  return (
    <dialog
      ref={dialog}
      className={`${dialogStyles.dialog ?? ''} ${dialogStyles.wide ?? ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <h2 id={titleId} className={dialogStyles.title}>
        {c('title')}
      </h2>
      <p className={dialogStyles.question}>{c('message', { model: model.data?.name ?? '' })}</p>
      {read.isError ? (
        <p role="alert">{c('failed')}</p>
      ) : rows === undefined ? (
        <p>{c('loading')}</p>
      ) : all.length === 0 ? (
        <p>{c('none')}</p>
      ) : (
        <div className={styles.manager}>
          <div className={styles.tableFrame}>
            <table className={styles.table} aria-label={c('title')}>
              <thead>
                <tr>
                  <th>{c('property')}</th>
                  <th>{c('newName')}</th>
                  <th>{c('used')}</th>
                </tr>
              </thead>
              <tbody>
                {all.map((row) => (
                  <tr
                    key={row.key}
                    aria-selected={selected.includes(row.key)}
                    className={styles.row}
                    onMouseDown={() => {
                      pointer.current = true;
                    }}
                    onFocus={() => {
                      if (!pointer.current && !selected.includes(row.key)) {
                        setSelected([row.key]);
                      }
                      pointer.current = false;
                    }}
                    onClick={(event) => {
                      pointer.current = false;
                      select(row.key, event.ctrlKey || event.metaKey);
                    }}
                  >
                    <td>{row.key === '' ? <em>{c('blank')}</em> : row.key}</td>
                    <td>
                      <input
                        ref={(element) => {
                          if (element === null) {
                            inputs.current.delete(row.key);
                          } else {
                            inputs.current.set(row.key, element);
                          }
                        }}
                        className={`${styles.cell ?? ''} ${row.newName === row.key ? '' : (styles.changed ?? '')}`}
                        aria-label={c('newNameOf', { key: row.key })}
                        value={row.newName}
                        onFocus={() => {
                          editStart.current = row.newName;
                        }}
                        onChange={(event) => {
                          const newName = event.currentTarget.value;
                          setRows((current) =>
                            current?.map((each) =>
                              each.key === row.key ? { ...each, newName } : each,
                            ),
                          );
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            event.currentTarget.blur();
                          } else if (event.key === 'Escape') {
                            // Escape ends the edit of the cell, not the dialog.
                            event.preventDefault();
                            event.stopPropagation();
                            const newName = editStart.current;
                            setRows((current) =>
                              current?.map((each) =>
                                each.key === row.key ? { ...each, newName } : each,
                              ),
                            );
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    </td>
                    <td className={styles.count}>{String(row.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.side}>
            <button
              type="button"
              className={dialogStyles.button}
              disabled={selected.length === 0}
              onClick={() => {
                setDeleted((current) => [...current, ...selected]);
                setRows((current) => current?.filter((row) => !selected.includes(row.key)));
                setSelected([]);
              }}
            >
              {c('delete')}
            </button>
            <button
              type="button"
              className={dialogStyles.button}
              disabled={selected.length === 0}
              onClick={() => {
                const [first] = selected;
                const input = first === undefined ? undefined : inputs.current.get(first);
                input?.focus();
                input?.select();
              }}
            >
              {c('rename')}
            </button>
          </div>
        </div>
      )}
      <div className={dialogStyles.buttons}>
        <button
          type="button"
          className={dialogStyles.button}
          disabled={change === undefined}
          onClick={apply}
        >
          {c('ok')}
        </button>
        <button type="button" className={dialogStyles.button} onClick={onClose}>
          {c('cancel')}
        </button>
      </div>
    </dialog>
  );
}
