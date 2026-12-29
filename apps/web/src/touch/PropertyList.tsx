// The user properties of an object in the touch shell's details sheet (touch-shell-plan §2.7,
// #173), with what the classic shell's Properties tab does (`workbench/properties/PropertiesTab.tsx`,
// Archi's UserPropertiesSection) for a finger:
// - each property is a row with its name and value as fields, which apply on Enter or when they are
//   left; the name suggests the keys of the model, the value the values used with its key;
// - a value that holds a link has a button that opens it;
// - a row's `⋯` moves it up or down, or removes it, instead of a drag and a selection of rows;
// - New adds a row at the end and edits its name at once; New Multiple... adds keys of the model
//   with empty values; Sort by Name sorts the rows.
// The edits are those of `property-rows.ts` of `@webarchi/editing`; a name or value applies at the
// version that the row showed when its typing started. A field and an open `⋯` stay with their property
// when someone else changes the list (#623, `model/propertyIds.ts`). `Manage...` opens the Properties
// Manager (#176).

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
import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { laterFailures } from '../api/panelReads.ts';
import { propertyKeysQuery, propertyValuesQuery } from '../api/queries.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { KeptContent, NotReadAgain, useKept } from '../KeptContent.tsx';
import { useDraft } from '../model/draft.ts';
import { useOwners } from '../model/owners.ts';
import { usePropertyIds } from '../model/propertyIds.ts';
import type { SelectedObject } from '../model/selected.ts';
import { openPropertiesManager } from '../model/managers.ts';
import { focusIsFree, focusNow } from '../focusMoves.ts';
import { UntilRead, type FirstRead } from '../UntilRead.tsx';
import { BackLayer } from './BackLayer.tsx';
import { cls } from './classes.ts';
import { Check, onFieldKey } from './ObjectFields.tsx';
import { PointMenu } from './PointMenu.tsx';

/** The properties of one object, which a reader only reads. */
export function PropertyList({
  modelId,
  object,
  canEdit,
}: {
  modelId: string;
  object: SelectedObject;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const result = useOwners({ modelId, selection: [object] });
  if (result.status === 'pending') {
    return (
      <p role="status" className={cls('muted')}>
        {t('touch.details.loading')}
      </p>
    );
  }
  if (result.status === 'error') {
    return (
      <p role="alert" className={cls('error')}>
        {t('properties.failed', { message: result.message })}
      </p>
    );
  }
  const [owner] = result.owners;
  return owner === undefined ? null : (
    <KeptContent unanswered={result.unanswered}>
      <Rows modelId={modelId} owner={owner} canEdit={canEdit} />
    </KeptContent>
  );
}

/** What a field of a row applies to: the row and its owner, as they were when typing started. */
interface RowAt {
  readonly row: PropertyRow;
  readonly owners: readonly Owner[];
}

/** The rows of one owner: the touch shell's sheet shows one object. */
function Rows({ modelId, owner, canEdit }: { modelId: string; owner: Owner; canEdit: boolean }) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  const kept = useKept();
  const owners = [owner];
  const rows = propertyRows(owners);
  /** What the fields of a row, and its menu, stay with. */
  const { ids, edited } = usePropertyIds(rows, false);
  const keysList = useId();
  const valuesList = useId();
  /** The key of the value being edited, for its suggestions. */
  const [valueKey, setValueKey] = useState<string | undefined>(undefined);
  const keys = useQuery({ ...propertyKeysQuery(modelId), enabled: canEdit });
  const values = useQuery({
    ...propertyValuesQuery(modelId, valueKey ?? ''),
    enabled: canEdit && valueKey !== undefined,
  });
  const [menu, setMenu] = useState<
    { readonly at: { x: number; y: number }; readonly id: number } | undefined
  >(undefined);
  const [adding, setAdding] = useState(false);
  // After New, the name of the new row takes the focus once the row is there, which its write's
  // answer may hold for seconds: unless a field took the focus meanwhile (#262).
  const [pendingNew, setPendingNew] = useState<
    { readonly at: number; readonly from: Element | null } | undefined
  >(undefined);
  const names = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => {
    if (pendingNew !== undefined && rows.length > pendingNew.at) {
      setPendingNew(undefined);
      if (focusIsFree(pendingNew.from)) {
        names.current[pendingNew.at]?.focus();
      }
    }
  }, [pendingNew, rows.length]);

  const apply = (label: string, operation: Operation | undefined) => {
    if (operation !== undefined) {
      void run(label, operation);
    }
  };

  /** Applies the name or the value of a row, at the version that its typing started on. */
  const setCell = (id: number, at: RowAt, change: { key: string } | { value: string }) => {
    const operation = setRow(at.owners, at.row, change);
    if (operation !== undefined) {
      const label =
        'key' in change ? 'editing.labels.setPropertyName' : 'editing.labels.setProperty';
      edited(id, change, run(t(label), operation));
    }
  };

  const newRow = () => {
    const operation = addRow(owners);
    if (operation === undefined) {
      return;
    }
    setPendingNew({ at: rows.length, from: focusNow() });
    void run(t('editing.labels.addProperty'), operation).then((result) => {
      // A refused New has no row to edit.
      if (result === undefined) {
        setPendingNew(undefined);
      }
    });
  };

  const menuAt = menu === undefined ? -1 : ids.indexOf(menu.id);
  const menuRow = rows[menuAt];
  return (
    <>
      {rows.length === 0 ? (
        <p className={cls('muted')}>{t('touch.details.none')}</p>
      ) : (
        <ul className={cls('propertyRows')} aria-label={t('properties.table.label')}>
          {rows.map((row, index) => {
            const link = row.value === undefined ? undefined : linkOf(row.value);
            const at: RowAt = { row, owners };
            const name = row.key.trim() === '' ? t('properties.table.blank') : row.key;
            const id = ids[index] ?? -1;
            return (
              <li key={id} className={cls('propertyRow')}>
                <Cell
                  inputRef={(element) => {
                    names.current[index] = element;
                  }}
                  label={t('touch.properties.name', { position: index + 1 })}
                  value={row.key}
                  at={at}
                  list={keysList}
                  readOnly={!canEdit}
                  onCommit={(text, typedAt) => {
                    setCell(id, typedAt, { key: text });
                  }}
                />
                <Cell
                  label={t('touch.properties.value', { name })}
                  value={row.value ?? ''}
                  at={at}
                  list={valuesList}
                  readOnly={!canEdit}
                  onFocus={() => {
                    setValueKey(row.key);
                  }}
                  onCommit={(text, typedAt) => {
                    setCell(id, typedAt, { value: text });
                  }}
                />
                <span className={cls('propertyTools')}>
                  {link === undefined ? null : (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cls('barButton')}
                      aria-label={t('touch.properties.openLink', { name })}
                    >
                      <span aria-hidden="true">↗</span>
                    </a>
                  )}
                  {canEdit ? (
                    <button
                      type="button"
                      className={cls('barButton')}
                      disabled={kept}
                      aria-haspopup="menu"
                      aria-label={t('touch.properties.actions', { name })}
                      onClick={(event) => {
                        const box = event.currentTarget.getBoundingClientRect();
                        setMenu({ at: { x: box.left, y: box.bottom }, id });
                      }}
                    >
                      <span aria-hidden="true">⋯</span>
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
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
      {canEdit ? (
        <div
          className={cls('objectActions')}
          role="toolbar"
          aria-label={t('properties.table.tools')}
        >
          <button type="button" className={cls('action')} disabled={kept} onClick={newRow}>
            {t('properties.table.new')}
          </button>
          <button
            type="button"
            className={cls('action')}
            disabled={kept}
            onClick={() => {
              setAdding(true);
            }}
          >
            {t('properties.table.newMultiple')}
          </button>
          {rows.length > 1 ? (
            <button
              type="button"
              className={cls('action')}
              disabled={kept}
              onClick={() => {
                apply(t('editing.labels.sortProperties'), sortRows(owner));
              }}
            >
              {t('properties.table.sortByName')}
            </button>
          ) : null}
          <button
            type="button"
            className={cls('action')}
            onClick={() => {
              openPropertiesManager();
            }}
          >
            {t('properties.table.manage')}
          </button>
        </div>
      ) : null}
      <PointMenu
        at={menuRow === undefined ? undefined : menu?.at}
        label={t('touch.properties.actions', {
          name:
            menuRow === undefined || menuRow.key.trim() === ''
              ? t('properties.table.blank')
              : menuRow.key,
        })}
        entries={
          menu === undefined
            ? []
            : [
                {
                  id: 'up',
                  label: t('touch.properties.moveUp'),
                  disabled: kept || menuAt === 0,
                },
                {
                  id: 'down',
                  label: t('touch.properties.moveDown'),
                  disabled: kept || menuAt === rows.length - 1,
                },
                {
                  id: 'remove',
                  label: t('properties.table.remove'),
                  separated: true,
                  disabled: kept,
                },
              ]
        }
        onAction={(id) => {
          if (menuRow === undefined) {
            return;
          }
          if (id === 'remove') {
            apply(t('editing.labels.removeProperty'), removeRows(owners, [menuRow]));
          } else {
            apply(
              t('editing.labels.moveProperty'),
              moveRows(owner, [menuRow], id === 'up' ? menuAt - 1 : menuAt + 2),
            );
          }
        }}
        onClose={() => {
          setMenu(undefined);
        }}
      />
      <AddKeys
        open={adding}
        read={keys}
        onAdd={(chosen, unique) => {
          setAdding(false);
          apply(t('editing.labels.addProperties'), addKeys(owners, chosen, unique));
        }}
        onCancel={() => {
          setAdding(false);
        }}
      />
    </>
  );
}

/** The name or the value of a row, applied at the row and owners as typing started. */
function Cell({
  label,
  value,
  at,
  list,
  readOnly,
  inputRef,
  onFocus,
  onCommit,
}: {
  label: string;
  value: string;
  at: RowAt;
  list: string;
  readOnly: boolean;
  inputRef?: (element: HTMLInputElement | null) => void;
  onFocus?: () => void;
  onCommit: (text: string, at: RowAt) => void;
}) {
  const kept = useKept();
  const { draft, change, commit, leave, giveUp } = useDraft(label, value, at, onCommit);
  return (
    <input
      ref={inputRef}
      className={cls('input')}
      aria-label={label}
      value={draft}
      list={list}
      readOnly={readOnly || kept}
      enterKeyHint="done"
      onFocus={onFocus}
      onChange={(event) => {
        change(nameText(event.currentTarget.value));
      }}
      onKeyDown={(event) => {
        onFieldKey(event, { apply: commit, giveUp });
      }}
      onBlur={leave}
    />
  );
}

/**
 * New Multiple... (UserPropertiesKeySelectionDialog): the keys of the model to check, Select All
 * and Deselect All, and Add Selected, Add Unique (only the keys an object does not have), or
 * Cancel. Without keys in the model, nothing can be added; nor before they are read, or when they
 * could not be, which the sheet says in their place (#562).
 */
function AddKeys({
  open,
  read,
  onAdd,
  onCancel,
}: {
  open: boolean;
  /** The keys of the model. */
  read: FirstRead<{ readonly keys: readonly string[] }>;
  onAdd: (keys: readonly string[], unique: boolean) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const unanswered = laterFailures(read);
  const waits = useKept(unanswered) || read.data === undefined;
  const keys = read.data?.keys ?? [];
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (open) {
      setChecked(new Set());
    }
  }, [open]);
  const chosen = keys.filter((key) => checked.has(key));
  return (
    <ModalOverlay
      className={cls('overlay')}
      isOpen={open}
      isDismissable
      onOpenChange={(next) => {
        if (!next) {
          onCancel();
        }
      }}
    >
      <Modal className={cls('picker')}>
        <BackLayer />
        <Dialog className={cls('pickerDialog')}>
          <div className={cls('pickerHead')}>
            <Heading slot="title" className={cls('pickerTitle')}>
              {t('properties.table.addMultipleTitle')}
            </Heading>
          </div>
          <div className={cls('pickerBody')}>
            <p className={cls('pickerNote')}>{t('properties.table.addMultipleMessage')}</p>
            <UntilRead
              read={read}
              reading={t('managers.properties.loading')}
              failed={(message) => t('properties.table.keysFailed', { message })}
              className={cls('pickerNote')}
            />
            {read.data === undefined ? null : keys.length === 0 ? (
              <p className={cls('muted', 'pickerNote')}>{t('properties.table.noKeys')}</p>
            ) : (
              keys.map((key) => (
                <Check
                  key={key}
                  label={key}
                  checked={checked.has(key)}
                  disabled={waits}
                  onChange={(on) => {
                    const next = new Set(checked);
                    if (on) {
                      next.add(key);
                    } else {
                      next.delete(key);
                    }
                    setChecked(next);
                  }}
                />
              ))
            )}
            <NotReadAgain dialog unanswered={unanswered} />
          </div>
          <div className={cls('objectActions', 'dialogActions')}>
            <button
              type="button"
              className={cls('action')}
              disabled={waits}
              onClick={() => {
                setChecked(new Set(keys));
              }}
            >
              {t('properties.table.selectAll')}
            </button>
            <button
              type="button"
              className={cls('action')}
              disabled={waits}
              onClick={() => {
                setChecked(new Set());
              }}
            >
              {t('properties.table.deselectAll')}
            </button>
            <button
              type="button"
              className={cls('action')}
              disabled={waits || chosen.length === 0}
              onClick={() => {
                onAdd(chosen, false);
              }}
            >
              {t('properties.table.addSelected')}
            </button>
            <button
              type="button"
              className={cls('action')}
              disabled={waits || chosen.length === 0}
              onClick={() => {
                onAdd(chosen, true);
              }}
            >
              {t('properties.table.addUnique')}
            </button>
            <button type="button" className={cls('action')} onClick={onCancel}>
              {t('properties.table.cancel')}
            </button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
