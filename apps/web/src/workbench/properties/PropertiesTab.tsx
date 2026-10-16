// The Properties tab, as Archi's UserPropertiesSection edits user properties
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/
// UserPropertiesSection.java, ui/dialog/UserPropertiesKeySelectionDialog.java):
// - a table of Name and Value, with an icon before a value that holds a link;
// - a cell is edited by a double click, or a click on a row that is selected already, or Enter on
//   a row (its name); Enter applies, Tab goes on to the next cell, Escape cancels, and leaving
//   the cell applies; the name offers the keys of the model, the value the values used with the
//   key;
// - New inserts after the selected row, or at the end, and edits its name at once; a double click
//   below the rows does the same; New Multiple... adds keys of the model with empty values;
//   Remove removes the selected rows;
// - rows are moved by dragging them, and sorted by the Name header, for one object;
// - several selected objects show the keys that all have (propertyRows.ts).
// The table, its tools, and its context menu are one with Archi's; Manage... opens the Properties
// Manager (iteration 15). It edits the properties of the model, folders, concepts, views, and the
// diagram components with properties of their own (a group, a note, an image, a plain connection).

import { queryOptions, useQueries, useQuery, type UseQueryOptions } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import {
  conceptQuery,
  folderQuery,
  modelQuery,
  propertyKeysQuery,
  propertyValuesQuery,
  viewQuery,
} from '../../api/queries.ts';
import { useEditing } from '../../editing/EditingContext.tsx';
import { targetOf } from '../../editing/targets.ts';
import { nameText } from '../../editing/text.ts';
import { ContextMenu } from '../../menu/ContextMenu.tsx';
import { componentIn } from '../componentIn.ts';
import { openPropertiesManager } from '../managers.ts';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';
import styles from './PropertiesPanel.module.css';
import {
  addKeys,
  addRow,
  linkOf,
  moveRows,
  propertyRows,
  removeRows,
  setRow,
  sortRows,
  type Owner,
  type PropertyRow,
} from './propertyRows.ts';

const textOf = (object: Record<string, unknown>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/** The read of a selected object, as the table's owner of properties. */
function ownerQuery(modelId: string, selected: Selected): OwnerQuery {
  const target = targetOf(selected);
  switch (target?.kind) {
    case 'model':
      return queryOptions({
        ...modelQuery(modelId),
        select: (data): Owner => ({ target, version: data.version, properties: data.properties }),
      }) as unknown as OwnerQuery;
    case 'folder':
      return queryOptions({
        ...folderQuery(modelId, target.id),
        select: (data): Owner => ({ target, version: data.version, properties: data.properties }),
      }) as unknown as OwnerQuery;
    case 'concept':
      return queryOptions({
        ...conceptQuery(modelId, target.id),
        select: (data): Owner => ({ target, version: data.version, properties: data.properties }),
      }) as unknown as OwnerQuery;
    case 'view':
      return queryOptions({
        ...viewQuery(modelId, target.id),
        select: (data): Owner => ({
          target,
          version: data.version,
          properties: (Array.isArray(data.view.properties)
            ? (data.view.properties as Record<string, unknown>[])
            : []
          ).map((property) => ({ key: textOf(property, 'key'), value: textOf(property, 'value') })),
        }),
      }) as unknown as OwnerQuery;
    case 'component': {
      // A diagram component without a concept (a group, a note): its properties come with its
      // view, and its version with the view's versions (iteration 11).
      const viewId = selected.component?.viewId ?? '';
      return queryOptions({
        ...viewQuery(modelId, viewId),
        select: (data): Owner => {
          const found = componentIn(data.view, target.id);
          return {
            target,
            version: data.versions[target.id] ?? '',
            properties: (Array.isArray(found?.properties)
              ? (found.properties as Record<string, unknown>[])
              : []
            ).map((property) => ({
              key: textOf(property, 'key'),
              value: textOf(property, 'value'),
            })),
          };
        },
      }) as unknown as OwnerQuery;
    }
    default:
      throw new Error(`No properties for ${selected.kind} ${selected.id}`);
  }
}

/** The reads of the owners, of different read models, as one kind of query. */
type OwnerQuery = UseQueryOptions<unknown, Error, Owner>;

/** The objects of the selection whose properties the table shows, as they were read. */
function useOwners():
  | { readonly status: 'pending' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'success'; readonly owners: Owner[] } {
  const { modelId, selection } = useWorkbench();
  const objects = selection.filter((each) => targetOf(each) !== undefined);
  const results = useQueries({ queries: objects.map((each) => ownerQuery(modelId, each)) });
  const failed = results.find((result) => result.isError);
  if (failed?.error != null) {
    return { status: 'error', message: failed.error.message };
  }
  const owners = results.flatMap((result) => (result.data === undefined ? [] : [result.data]));
  return owners.length === objects.length && owners.length > 0
    ? { status: 'success', owners }
    : { status: 'pending' };
}

type Column = 'key' | 'value';

interface Editing {
  /** The place of the row, for Tab to go on from. */
  readonly row: number;
  /**
   * The row and its objects as they were when the edit started, which the edit applies to, at
   * their versions then: the rows may be read again meanwhile, and a key that an edit gave
   * another object can merge two rows. A change by someone else since then conflicts, rather
   * than the remembered place naming another property at the newer version.
   */
  readonly shown: PropertyRow;
  readonly owners: readonly Owner[];
  readonly column: Column;
  readonly text: string;
}

export function PropertiesTab() {
  const { t } = useTranslation();
  const result = useOwners();
  if (result.status === 'pending') {
    return <p className={styles.muted}>{t('workbench.tree.loading')}</p>;
  }
  if (result.status === 'error') {
    return (
      <p role="alert" className={styles.error}>
        {t('properties.failed', { message: result.message })}
      </p>
    );
  }
  return <PropertiesEditor owners={result.owners} />;
}

function PropertiesEditor({ owners }: { owners: readonly Owner[] }) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const { run } = useEditing();
  const rows = propertyRows(owners);
  const [only] = owners;
  const single = owners.length === 1 ? only : undefined;
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const anchor = useRef<number | undefined>(undefined);
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const [pendingNew, setPendingNew] = useState<{ at: number; count: number } | undefined>();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const [adding, setAdding] = useState(false);
  const [dropAt, setDropAt] = useState<number | undefined>(undefined);
  const tableRef = useRef<HTMLTableElement>(null);
  const keysList = useId();
  const valuesList = useId();
  const keys = useQuery(propertyKeysQuery(modelId));
  const editedKey = editing === undefined ? '' : (rows[editing.row]?.key ?? '');
  const values = useQuery({
    ...propertyValuesQuery(modelId, editedKey),
    enabled: editing?.column === 'value',
  });

  // The rows that stay selected when the table changes.
  const chosen = rows.filter((_row, index) => selected.has(index));

  const apply = (label: string, operation: Operation | undefined) => {
    if (operation !== undefined) {
      void run(label, operation);
    }
  };

  // After New, the name of the new row is edited once the row is there.
  useEffect(() => {
    if (pendingNew !== undefined && rows.length > pendingNew.count) {
      const row = rows[pendingNew.at];
      setPendingNew(undefined);
      setSelected(new Set([pendingNew.at]));
      if (row !== undefined) {
        setEditing({ row: pendingNew.at, shown: row, owners, column: 'key', text: row.key });
      }
    }
  }, [pendingNew, rows, owners]);

  const startEdit = (row: number, column: Column) => {
    const shown = rows[row];
    if (shown !== undefined) {
      setEditing({
        row,
        shown,
        owners,
        column,
        text: column === 'key' ? shown.key : (shown.value ?? ''),
      });
    }
  };

  /** Applies the cell, and goes on to the next or previous cell for Tab. */
  const commitCell = (step?: 1 | -1) => {
    const current = editing;
    if (current === undefined) {
      return;
    }
    setEditing(undefined);
    const row = current.shown;
    const change = current.column === 'key' ? { key: current.text } : { value: current.text };
    const unchanged =
      current.column === 'key' ? row.key === current.text : row.value === current.text;
    if (!unchanged) {
      apply(
        current.column === 'key'
          ? t('editing.labels.setPropertyName')
          : t('editing.labels.setProperty'),
        setRow(current.owners, row, change),
      );
    }
    if (step !== undefined) {
      const cells = rows.length * 2;
      const at = current.row * 2 + (current.column === 'key' ? 0 : 1) + step;
      if (at >= 0 && at < cells) {
        startEdit(Math.floor(at / 2), at % 2 === 0 ? 'key' : 'value');
      }
    }
  };

  const newRow = () => {
    const [after] = single === undefined ? [] : chosen.slice(-1);
    const at = after === undefined ? rows.length : rows.indexOf(after) + 1;
    const operation = addRow(owners, after);
    if (operation === undefined) {
      return;
    }
    setPendingNew({ at, count: rows.length });
    void run(t('editing.labels.addProperty'), operation).then((result) => {
      // A refused New has no row to edit; a later growth of the table is not its row.
      if (result === undefined) {
        setPendingNew(undefined);
      }
    });
  };

  const removeChosen = () => {
    setSelected(new Set());
    apply(t('editing.labels.removeProperty'), removeRows(owners, chosen));
  };

  const sort = () => {
    if (single !== undefined) {
      apply(t('editing.labels.sortProperties'), sortRows(single));
    }
  };

  const clickRow = (event: MouseEvent, index: number) => {
    if (event.shiftKey && anchor.current !== undefined) {
      const [from, to] = [anchor.current, index].sort((a, b) => a - b) as [number, number];
      setSelected(new Set(Array.from({ length: to - from + 1 }, (_each, at) => from + at)));
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(selected);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      setSelected(next);
    } else {
      setSelected(new Set([index]));
    }
    anchor.current = index;
  };

  const onRowKey = (event: KeyboardEvent, index: number) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      startEdit(index, 'key');
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.min(
        rows.length - 1,
        Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)),
      );
      setSelected(new Set([next]));
      anchor.current = next;
      tableRef.current?.querySelectorAll<HTMLElement>('tbody tr')[next]?.focus();
    }
  };

  const onDragStart = (event: DragEvent, index: number) => {
    if (!selected.has(index)) {
      setSelected(new Set([index]));
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-webarchi-properties', String(index));
  };
  const onDragOver = (event: DragEvent, index: number) => {
    if (!event.dataTransfer.types.includes('application/x-webarchi-properties')) {
      return;
    }
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    setDropAt(event.clientY > box.top + box.height / 2 ? index + 1 : index);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    const at = dropAt ?? rows.length;
    setDropAt(undefined);
    const dragged = Number(event.dataTransfer.getData('application/x-webarchi-properties'));
    const moving = selected.has(dragged) ? chosen : rows.filter((_row, index) => index === dragged);
    if (single === undefined || moving.length === 0) {
      return;
    }
    apply(
      moving.length > 1 ? t('editing.labels.moveProperties') : t('editing.labels.moveProperty'),
      moveRows(single, moving, at),
    );
  };

  const cellEditor = (column: Column) =>
    editing === undefined ? null : (
      <input
        className={styles.cellInput}
        aria-label={
          column === 'key' ? t('properties.table.keyField') : t('properties.table.valueField')
        }
        list={column === 'key' ? keysList : valuesList}
        value={editing.text}
        // The cell takes the focus when it is edited, as Archi's cell editor does.
        autoFocus
        onFocus={(event) => {
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setEditing({ ...editing, text: nameText(event.currentTarget.value) });
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') {
            event.preventDefault();
            commitCell();
          } else if (event.key === 'Tab') {
            event.preventDefault();
            commitCell(event.shiftKey ? -1 : 1);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setEditing(undefined);
          }
        }}
        onBlur={() => {
          commitCell();
        }}
        onClick={(event) => {
          event.stopPropagation();
        }}
      />
    );

  return (
    <div className={styles.properties}>
      <div
        className={styles.tableArea}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuAt({ x: event.clientX, y: event.clientY });
        }}
        onDoubleClick={(event) => {
          // Below the rows, a double click adds a property, as in Archi.
          if (!(event.target instanceof Element) || event.target.closest('tr') === null) {
            newRow();
          }
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('application/x-webarchi-properties')) {
            event.preventDefault();
          }
        }}
        onDrop={onDrop}
      >
        <table
          ref={tableRef}
          className={`${styles.table ?? ''} ${styles.editable ?? ''}`}
          aria-label={t('properties.table.label')}
        >
          <thead>
            <tr>
              <th scope="col" className={styles.linkColumn}>
                <span className={styles.hidden}>{t('properties.table.openLink')}</span>
              </th>
              <th scope="col">
                {single === undefined ? (
                  t('properties.name')
                ) : (
                  <button
                    type="button"
                    className={styles.sort}
                    title={t('properties.table.sortByName')}
                    onClick={sort}
                  >
                    {t('properties.name')}
                  </button>
                )}
              </th>
              <th scope="col">{t('properties.value')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={3} className={styles.muted}>
                  {t('properties.noProperties')}
                </td>
              </tr>
            ) : (
              rows.map((row: PropertyRow, index) => {
                const link = row.value === undefined ? undefined : linkOf(row.value);
                return (
                  <tr
                    // Keys may repeat, as in Archi; the place tells them apart.
                    key={index}
                    aria-selected={selected.has(index)}
                    data-selected={selected.has(index) || undefined}
                    data-drop-before={dropAt === index || undefined}
                    data-drop-after={
                      dropAt === rows.length && index === rows.length - 1 ? true : undefined
                    }
                    tabIndex={selected.has(index) || (selected.size === 0 && index === 0) ? 0 : -1}
                    draggable={single !== undefined && editing === undefined}
                    onClick={(event) => {
                      clickRow(event, index);
                    }}
                    onKeyDown={(event) => {
                      onRowKey(event, index);
                    }}
                    onDragStart={(event) => {
                      onDragStart(event, index);
                    }}
                    onDragOver={(event) => {
                      onDragOver(event, index);
                    }}
                    onDragEnd={() => {
                      setDropAt(undefined);
                    }}
                  >
                    <td className={styles.linkColumn}>
                      {link === undefined ? null : (
                        <a
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t('properties.table.openLink')}
                          aria-label={t('properties.table.openLink')}
                          className={styles.link}
                        >
                          ↗
                        </a>
                      )}
                    </td>
                    {(['key', 'value'] as const).map((column) => {
                      const editingHere = editing?.row === index && editing.column === column;
                      const text =
                        column === 'key'
                          ? row.key.trim() === ''
                            ? t('properties.table.blank')
                            : row.key
                          : (row.value ?? t('properties.table.multipleValues'));
                      const dim =
                        (column === 'key' && row.key.trim() === '') ||
                        (column === 'value' && row.value === undefined);
                      return (
                        <td
                          key={column}
                          className={[
                            dim ? styles.muted : undefined,
                            column === 'value' && link !== undefined ? styles.linkValue : undefined,
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onClick={() => {
                            // A click on a cell of a row that is selected alone edits it.
                            if (selected.size === 1 && selected.has(index) && !editingHere) {
                              startEdit(index, column);
                            }
                          }}
                          onDoubleClick={(event) => {
                            event.stopPropagation();
                            startEdit(index, column);
                          }}
                        >
                          {editingHere ? cellEditor(column) : text}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <datalist id={keysList}>
          {(keys.data?.keys ?? []).map((key) => (
            <option key={key} value={key} />
          ))}
        </datalist>
        <datalist id={valuesList}>
          {(values.data?.values ?? []).map((value) => (
            <option key={value} value={value} />
          ))}
        </datalist>
      </div>
      <div className={styles.tools} role="toolbar" aria-label={t('properties.table.tools')}>
        <button type="button" className={styles.tool} onClick={newRow}>
          {t('properties.table.new')}
        </button>
        <button
          type="button"
          className={styles.tool}
          onClick={() => {
            setAdding(true);
          }}
        >
          {t('properties.table.newMultiple')}
        </button>
        <button
          type="button"
          className={styles.tool}
          disabled={chosen.length === 0}
          onClick={removeChosen}
        >
          {t('properties.table.remove')}
        </button>
        <button type="button" className={styles.tool} onClick={openPropertiesManager}>
          {t('properties.table.manage')}
        </button>
      </div>
      {menuAt === undefined ? null : (
        <ContextMenu
          label={t('properties.table.tools')}
          entries={[
            { kind: 'action', id: 'new', label: t('properties.table.new') },
            { kind: 'action', id: 'newMultiple', label: t('properties.table.newMultiple') },
            {
              kind: 'action',
              id: 'remove',
              label: t('properties.table.remove'),
              disabled: chosen.length === 0,
            },
            { kind: 'separator' },
            { kind: 'action', id: 'manage', label: t('properties.table.manage') },
          ]}
          at={menuAt}
          onChoose={(id) => {
            if (id === 'new') {
              newRow();
            } else if (id === 'newMultiple') {
              setAdding(true);
            } else if (id === 'manage') {
              openPropertiesManager();
            } else {
              removeChosen();
            }
          }}
          onClose={() => {
            setMenuAt(undefined);
          }}
        />
      )}
      {adding ? (
        <AddMultipleDialog
          keys={keys.data?.keys ?? []}
          onAdd={(chosenKeys, unique) => {
            setAdding(false);
            apply(t('editing.labels.addProperties'), addKeys(owners, chosenKeys, unique));
          }}
          onCancel={() => {
            setAdding(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * New Multiple... (UserPropertiesKeySelectionDialog): the keys of the model to check, Select All
 * and Deselect All, and Add Selected, Add Unique (only the keys an object does not have), or
 * Cancel. Without keys in the model, nothing can be added.
 */
function AddMultipleDialog({
  keys,
  onAdd,
  onCancel,
}: {
  keys: readonly string[];
  onAdd: (keys: readonly string[], unique: boolean) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const element = dialog.current;
    if (element !== null && !element.open) {
      if (typeof element.showModal === 'function') {
        element.showModal();
      } else {
        element.setAttribute('open', '');
      }
    }
  }, []);
  const chosen = keys.filter((key) => checked.has(key));
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => {
        // The keys of the modal dialog stay in it, as in ConfirmDialog.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <h2 id={titleId} className={styles.dialogTitle}>
        {t('properties.table.addMultipleTitle')}
      </h2>
      <p>{t('properties.table.addMultipleMessage')}</p>
      {keys.length === 0 ? (
        <p className={styles.muted}>{t('properties.table.noKeys')}</p>
      ) : (
        <ul className={styles.keyList}>
          {keys.map((key) => (
            <li key={key}>
              <label>
                <input
                  type="checkbox"
                  checked={checked.has(key)}
                  onChange={(event) => {
                    const next = new Set(checked);
                    if (event.currentTarget.checked) {
                      next.add(key);
                    } else {
                      next.delete(key);
                    }
                    setChecked(next);
                  }}
                />{' '}
                {key}
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.dialogButtons}>
        <button
          type="button"
          className={styles.tool}
          onClick={() => {
            setChecked(new Set(keys));
          }}
        >
          {t('properties.table.selectAll')}
        </button>
        <button
          type="button"
          className={styles.tool}
          onClick={() => {
            setChecked(new Set());
          }}
        >
          {t('properties.table.deselectAll')}
        </button>
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.tool}
          disabled={keys.length === 0}
          onClick={() => {
            onAdd(chosen, false);
          }}
        >
          {t('properties.table.addSelected')}
        </button>
        <button
          type="button"
          className={styles.tool}
          disabled={keys.length === 0}
          onClick={() => {
            onAdd(chosen, true);
          }}
        >
          {t('properties.table.addUnique')}
        </button>
        <button type="button" className={styles.tool} onClick={onCancel}>
          {t('properties.table.cancel')}
        </button>
      </div>
    </dialog>
  );
}
