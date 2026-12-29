// The Properties tab, as Archi's UserPropertiesSection edits user properties
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/
// UserPropertiesSection.java, ui/dialog/UserPropertiesKeySelectionDialog.java):
// - a table of Name and Value, with an icon before a value that holds a link;
// - a cell is edited by a double click, or a click on a row that is selected already, or Enter on
//   a row (its name); Enter applies, Tab goes on to the next cell, Escape cancels, and leaving
//   the cell applies; the name offers the keys of the model, the value the values used with the
//   key. A cell that the user did not change is no edit, also when it shows empty for a value that
//   differs between several objects, where Archi empties the value of them all (#632);
// - New inserts after the selected row, or at the end, and edits its name at once; a double click
//   below the rows does the same; New Multiple... adds keys of the model with empty values;
//   Remove removes the selected rows;
// - rows are moved by dragging them, and sorted by the Name header, for one object; a user who
//   may only read the model, by the app-api's `access` answer, drags no row (#412);
// - several selected objects show the keys that all have (`property-rows.ts` of
//   `@webarchi/editing`);
// - the cell that is edited and the rows selected stay with their property when someone else changes
//   the list (#623, `model/propertyIds.ts`).
// The table, its tools, and its context menu are one with Archi's; Manage... opens the Properties
// Manager (iteration 15). It edits the properties of the model, folders, concepts, views, and the
// diagram components with properties of their own (a group, a note, an image, a plain connection).

import { useQuery } from '@tanstack/react-query';
import type { Operation } from '@webarchi/app-api-client';
import {
  addKeys,
  addRow,
  linkOf,
  moveRows,
  nameText,
  propertyRows,
  removeRows,
  setRow,
  sortRows,
  type Owner,
  type PropertyRow,
} from '@webarchi/editing';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { laterFailures } from '../../api/panelReads.ts';
import { propertyKeysQuery, propertyValuesQuery } from '../../api/queries.ts';
import { useModalDialog } from '../../dialog/useModalDialog.ts';
import { useEditingActions } from '../../editing/EditingContext.tsx';
import { KeptContent, NotReadAgain, useKept } from '../../KeptContent.tsx';
import { ContextMenu } from '../../menu/ContextMenu.tsx';
import { Leave, type LeftField } from '../../model/leaving.ts';
import { openPropertiesManager } from '../../model/managers.ts';
import { useOwners } from '../../model/owners.ts';
import { sameTarget } from '../../model/propertyEdits.ts';
import { usePropertyIds } from '../../model/propertyIds.ts';
import { focusIsFree, focusNow } from '../../focusMoves.ts';
import { UntilRead, type FirstRead } from '../../UntilRead.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './PropertiesPanel.module.css';

type Column = 'key' | 'value';

interface Editing {
  /** The ID of the row, which the cell stays with (`model/propertyIds.ts`). */
  readonly id: number;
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
  /** Whether the user changed the text: a value that differs between several objects shows empty. */
  readonly changed: boolean;
  /**
   * What was asked of the editing as the cell was opened on a row that was certain to be the stored one;
   * nothing when an edit was not read yet (`model/appliedValue.ts`, #570).
   */
  readonly certainAt: number | undefined;
  /** Whether it was left while the panel could not be read again (`model/leaving.ts`, #596). */
  readonly left?: boolean;
}

export function PropertiesTab() {
  const { t } = useTranslation();
  const result = useOwners(useWorkbench());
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
  return (
    <KeptContent unanswered={result.unanswered}>
      <PropertiesEditor owners={result.owners} />
    </KeptContent>
  );
}

function PropertiesEditor({ owners }: { owners: readonly Owner[] }) {
  const { t } = useTranslation();
  const { modelId, canEdit: mayEdit } = useWorkbench();
  const { run, asked, atRest } = useEditingActions();
  const kept = useKept();
  const canEdit = mayEdit && !kept;
  const rows = propertyRows(owners);
  const [only] = owners;
  const single = owners.length === 1 ? only : undefined;
  /** The rows selected, and the one that a choice with Shift goes from, by their IDs. */
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const anchor = useRef<number | undefined>(undefined);
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const { ids, edited } = usePropertyIds(rows, single === undefined);
  /** Where the row of the cell is now; none without a cell. */
  const editedAt = editing === undefined ? -1 : ids.indexOf(editing.id);
  const [pendingNew, setPendingNew] = useState<
    { at: number; count: number; from: Element | null } | undefined
  >();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const [adding, setAdding] = useState(false);
  const [dropAt, setDropAt] = useState<number | undefined>(undefined);
  const tableRef = useRef<HTMLTableElement>(null);
  const keysList = useId();
  const valuesList = useId();
  const keys = useQuery(propertyKeysQuery(modelId));
  const editedKey = rows[editedAt]?.key ?? '';
  const values = useQuery({
    ...propertyValuesQuery(modelId, editedKey),
    enabled: editing?.column === 'value',
  });

  // A cell goes with its row, as when another tab removes the property, and its typing ends with it
  // (`Leave`): it does not come back with a row there.
  if (editing !== undefined && editedAt < 0) {
    setEditing(undefined);
  }

  // The rows that stay selected when the table changes.
  const chosen = rows.filter((_row, index) => selected.has(ids[index] ?? -1));

  const apply = (label: string, operation: Operation | undefined) => {
    if (operation !== undefined) {
      void run(label, operation);
    }
  };
  /**
   * Ends the cell before an edit of the rows is asked for (`Leave`), as the press on a button does by its
   * blur; one that was left while the panel could not be read again may still be open.
   */
  const leaveCell = () => {
    flushSync(() => {
      setEditing(undefined);
    });
  };

  // After New, the name of the new row is edited once the row is there, which the write's answer
  // may hold for seconds; its editor takes the focus, unless the user moved it on meanwhile
  // (#262): then the row is selected alone.
  useEffect(() => {
    if (pendingNew !== undefined && rows.length > pendingNew.count) {
      const row = rows[pendingNew.at];
      const id = ids[pendingNew.at];
      setPendingNew(undefined);
      setSelected(new Set(id === undefined ? [] : [id]));
      if (row !== undefined && id !== undefined && focusIsFree(pendingNew.from)) {
        const at = { id, shown: row, owners };
        const certainAt = atRest() ? asked() : undefined;
        setEditing({ ...at, column: 'key', text: row.key, changed: false, certainAt });
      }
    }
  }, [pendingNew, rows, ids, owners, asked, atRest]);

  const startEdit = (row: number, column: Column) => {
    const shown = rows[row];
    const id = ids[row];
    if (shown !== undefined && id !== undefined && !kept) {
      setEditing({
        id,
        shown,
        owners,
        column,
        text: column === 'key' ? shown.key : (shown.value ?? ''),
        changed: false,
        certainAt: atRest() ? asked() : undefined,
      });
    }
  };

  /** The edit of a cell that was applied or cancelled last, which the next render ends. */
  const ended = useRef<Editing | undefined>(undefined);
  /** Applies the cell, once, and goes on to the next or previous cell for Tab. */
  const commitCell = (step?: 1 | -1) => {
    const current = editing;
    if (current === undefined || current === ended.current) {
      return;
    }
    const held = heldInCell();
    if (kept) {
      if (held === undefined) {
        cancelCell();
      } else {
        setEditing({ ...current, left: true });
      }
      return;
    }
    cancelCell();
    if (held !== undefined) {
      const named = current.column === 'key';
      const change = named ? { key: current.text } : { value: current.text };
      // Those of several objects that the panel still reads get it, as they get a name.
      const operation = setRow(
        current.owners.map((owner) =>
          owners.some(({ target }) => sameTarget(target, owner.target))
            ? owner
            : { ...owner, properties: [] },
        ),
        current.shown,
        change,
      );
      if (operation !== undefined) {
        const label = named ? 'editing.labels.setPropertyName' : 'editing.labels.setProperty';
        edited(current.id, change, run(t(label), operation));
      }
    }
    if (step !== undefined) {
      const cells = rows.length * 2;
      const at = editedAt * 2 + (current.column === 'key' ? 0 : 1) + step;
      if (at >= 0 && at < cells) {
        startEdit(Math.floor(at / 2), at % 2 === 0 ? 'key' : 'value');
      }
    }
  };

  /**
   * What is typed in the cell, also when the user emptied one that showed empty for several objects, or
   * typed the text of the row over an edit that is not read yet, which that takes back (#570).
   */
  const heldInCell = () => {
    if (editing === undefined || editing === ended.current || !editing.changed) {
      return undefined;
    }
    const { column, shown, text, certainAt } = editing;
    return text === (column === 'key' ? shown.key : shown.value) && asked() === certainAt
      ? undefined
      : { field: t(`properties.table.${column}Field`), text };
  };
  /** Ends the cell without applying it. */
  const cancelCell = () => {
    ended.current = editing;
    // Another one that is opened meanwhile stays, as when this one goes with that (`Leave`).
    setEditing((now) => (now === editing ? undefined : now));
  };
  const leftCell: LeftField = {
    held: heldInCell,
    leave: () => {
      commitCell();
    },
    giveUp: cancelCell,
    left: () => editing?.left === true,
    stands: () => {
      const row = rows[editedAt];
      return row?.key === editing?.shown.key && row?.value === editing?.shown.value;
    },
  };

  const newRow = () => {
    if (kept) {
      return;
    }
    const [after] = single === undefined ? [] : chosen.slice(-1);
    const at = after === undefined ? rows.length : rows.indexOf(after) + 1;
    const operation = addRow(owners, after);
    if (operation === undefined) {
      return;
    }
    leaveCell();
    setPendingNew({ at, count: rows.length, from: focusNow() });
    void run(t('editing.labels.addProperty'), operation).then((result) => {
      // A refused New has no row to edit; a later growth of the table is not its row.
      if (result === undefined) {
        setPendingNew(undefined);
      }
    });
  };

  const addMultiple = () => {
    leaveCell();
    setAdding(true);
  };

  const removeChosen = () => {
    if (kept) {
      return;
    }
    leaveCell();
    setSelected(new Set());
    apply(t('editing.labels.removeProperty'), removeRows(owners, chosen));
  };

  const sort = () => {
    if (single !== undefined) {
      leaveCell();
      apply(t('editing.labels.sortProperties'), sortRows(single));
    }
  };

  const clickRow = (event: MouseEvent, id: number) => {
    const from = anchor.current === undefined ? -1 : ids.indexOf(anchor.current);
    if (event.shiftKey && from >= 0) {
      const [first, last] = [from, ids.indexOf(id)].sort((a, b) => a - b) as [number, number];
      setSelected(new Set(ids.slice(first, last + 1)));
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(selected);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      setSelected(next);
    } else {
      setSelected(new Set([id]));
    }
    anchor.current = id;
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
      setSelected(new Set(ids.slice(next, next + 1)));
      anchor.current = ids[next];
      tableRef.current?.querySelectorAll<HTMLElement>('tbody tr')[next]?.focus();
    }
  };

  // A reader drags no row (#412): the row is not draggable, a drag that starts all the same is
  // cancelled, and the table takes no drag of rows, so nothing is tried and no message says that
  // it was refused. The drop checks again, for a role that became `reader` during the drag.
  const takesRows = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('application/x-webarchi-properties')) {
      return false;
    }
    if (!canEdit) {
      // `none` shows that nothing drops here, as a view shows it to a reader's drag (#357).
      event.dataTransfer.dropEffect = 'none';
      return false;
    }
    return true;
  };
  const onDragStart = (event: DragEvent, id: number) => {
    if (!canEdit) {
      event.preventDefault();
      return;
    }
    if (!selected.has(id)) {
      setSelected(new Set([id]));
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-webarchi-properties', String(id));
  };
  const onDragOver = (event: DragEvent, index: number) => {
    if (!takesRows(event)) {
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
    if (!canEdit) {
      return;
    }
    const dragged = Number(event.dataTransfer.getData('application/x-webarchi-properties'));
    const moving = selected.has(dragged) ? chosen : rows.filter((_row, at) => ids[at] === dragged);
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
        readOnly={kept}
        // The cell takes the focus when it is edited, as Archi's cell editor does.
        autoFocus
        onFocus={(event) => {
          event.currentTarget.select();
        }}
        onChange={(event) => {
          const text = nameText(event.currentTarget.value);
          setEditing({ ...editing, text, changed: true, left: false });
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
            cancelCell();
          }
        }}
        onBlur={() => {
          commitCell();
        }}
        onClick={(event) => {
          event.stopPropagation();
        }}
        onDoubleClick={(event) => {
          // It chooses a word, and does not open the cell again.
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
          if (takesRows(event)) {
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
                    disabled={kept}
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
                const id = ids[index] ?? -1;
                return (
                  <tr
                    key={id}
                    aria-selected={selected.has(id)}
                    data-selected={selected.has(id) || undefined}
                    data-drop-before={dropAt === index || undefined}
                    data-drop-after={
                      dropAt === rows.length && index === rows.length - 1 ? true : undefined
                    }
                    tabIndex={selected.has(id) || (chosen.length === 0 && index === 0) ? 0 : -1}
                    draggable={canEdit && single !== undefined && editing === undefined}
                    onClick={(event) => {
                      clickRow(event, id);
                    }}
                    onKeyDown={(event) => {
                      onRowKey(event, index);
                    }}
                    onDragStart={(event) => {
                      onDragStart(event, id);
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
                      const editingHere = editing?.id === id && editing.column === column;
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
                            if (chosen.length === 1 && selected.has(id) && !editingHere) {
                              startEdit(index, column);
                            }
                          }}
                          onDoubleClick={(event) => {
                            event.stopPropagation();
                            startEdit(index, column);
                          }}
                        >
                          {editingHere ? <Leave of={editing.shown} {...leftCell} /> : null}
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
        <button type="button" className={styles.tool} disabled={kept} onClick={newRow}>
          {t('properties.table.new')}
        </button>
        <button type="button" className={styles.tool} disabled={kept} onClick={addMultiple}>
          {t('properties.table.newMultiple')}
        </button>
        <button
          type="button"
          className={styles.tool}
          disabled={kept || chosen.length === 0}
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
            { kind: 'action', id: 'new', label: t('properties.table.new'), disabled: kept },
            {
              kind: 'action',
              id: 'newMultiple',
              label: t('properties.table.newMultiple'),
              disabled: kept,
            },
            {
              kind: 'action',
              id: 'remove',
              label: t('properties.table.remove'),
              disabled: kept || chosen.length === 0,
            },
            { kind: 'separator' },
            { kind: 'action', id: 'manage', label: t('properties.table.manage') },
          ]}
          at={menuAt}
          onChoose={(id) => {
            if (id === 'new') {
              newRow();
            } else if (id === 'newMultiple') {
              addMultiple();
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
          read={keys}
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
 * Cancel. Without keys in the model, nothing can be added; nor before they are read, or when they
 * could not be, which the dialog says in their place (#562).
 */
export function AddMultipleDialog({
  read,
  onAdd,
  onCancel,
}: {
  /** The keys of the model. */
  read: FirstRead<{ readonly keys: readonly string[] }>;
  onAdd: (keys: readonly string[], unique: boolean) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const unanswered = laterFailures(read);
  const waits = useKept(unanswered) || read.data === undefined;
  const keys = read.data?.keys ?? [];
  const modal = useModalDialog(onCancel);
  const titleId = useId();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const chosen = keys.filter((key) => checked.has(key));
  return (
    <dialog {...modal} className={styles.dialog} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.dialogTitle}>
        {t('properties.table.addMultipleTitle')}
      </h2>
      <p>{t('properties.table.addMultipleMessage')}</p>
      <UntilRead
        read={read}
        reading={t('managers.properties.loading')}
        failed={(message) => t('properties.table.keysFailed', { message })}
      />
      {read.data === undefined ? null : keys.length === 0 ? (
        <p className={styles.muted}>{t('properties.table.noKeys')}</p>
      ) : (
        <ul className={styles.keyList}>
          {keys.map((key) => (
            <li key={key}>
              <label>
                <input
                  type="checkbox"
                  disabled={waits}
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
      <NotReadAgain dialog unanswered={unanswered} />
      <div className={styles.dialogButtons}>
        <button
          type="button"
          className={styles.tool}
          disabled={waits}
          onClick={() => {
            setChecked(new Set(keys));
          }}
        >
          {t('properties.table.selectAll')}
        </button>
        <button
          type="button"
          className={styles.tool}
          disabled={waits}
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
          disabled={waits || keys.length === 0}
          onClick={() => {
            onAdd(chosen, false);
          }}
        >
          {t('properties.table.addSelected')}
        </button>
        <button
          type="button"
          className={styles.tool}
          disabled={waits || keys.length === 0}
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
