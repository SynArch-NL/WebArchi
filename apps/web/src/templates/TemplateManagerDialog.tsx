// Archi's "Manage Templates" (com.archimatetool.templates/…/dialog/TemplateManagerDialog.java;
// Archi's own code, MIT): "My Templates", "Manage Templates"; the templates in a table, Add
// Template... for an .architemplate file, Remove, and the Name, Description, and File of the
// template chosen. A name or description emptied is not taken, as in Archi. The changes apply on
// OK and Cancel drops them, as Archi's dialog works on a copy of the collection.
// Where WebArchi differs (the refinement of iteration 17): no categories; File is the name of the
// file a template came from, with a download of the template as an .architemplate file; Remove
// deletes the template from the dataset, where Archi takes it out of the collection only.

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { download } from '../download.ts';
import styles from '../dialog/ConfirmDialog.module.css';
import own from './TemplateDialogs.module.css';
import {
  addTemplateFile,
  deleteTemplate,
  templateExportUrl,
  templateKeys,
  updateTemplate,
  useTemplates,
} from './templatesApi.ts';

interface Row {
  /** The ID of a stored template, or a key of a file to add. */
  readonly key: string;
  readonly stored: boolean;
  readonly name: string;
  readonly description: string;
  readonly source: string;
  readonly file?: File;
}

export function TemplateManagerDialog({ onClose }: { readonly onClose: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const templates = useTemplates();
  const [rows, setRows] = useState<Row[] | undefined>(undefined);
  const [removed, setRemoved] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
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

  // The dialog works on a copy, made once the templates are read.
  const list: Row[] =
    rows ??
    (templates.data?.items ?? []).map((item) => ({
      key: item.id,
      stored: true,
      name: item.name,
      description: item.description,
      source: item.source ?? '',
    }));
  const original = new Map((templates.data?.items ?? []).map((item) => [item.id, item]));
  const selected = list.find((row) => row.key === chosen);
  const edit = (change: Partial<Pick<Row, 'name' | 'description'>>) => {
    setRows(list.map((row) => (row.key === chosen ? { ...row, ...change } : row)));
  };

  const apply = async () => {
    setSaving(true);
    setFailure(undefined);
    try {
      for (const id of removed) {
        await deleteTemplate(id);
      }
      for (const row of list) {
        if (row.file !== undefined) {
          const added = await addTemplateFile(row.file);
          const before = { name: added.name, description: added.description };
          const changes = {
            ...(row.name !== before.name ? { name: row.name } : {}),
            ...(row.description !== before.description ? { description: row.description } : {}),
          };
          if (Object.keys(changes).length > 0) {
            await updateTemplate(added.id, changes);
          }
          continue;
        }
        const stored = original.get(row.key);
        if (stored === undefined) {
          continue;
        }
        const changes = {
          ...(row.name !== stored.name ? { name: row.name } : {}),
          ...(row.description !== stored.description ? { description: row.description } : {}),
        };
        if (Object.keys(changes).length > 0) {
          await updateTemplate(row.key, changes);
        }
      }
      onClose();
    } catch (error: unknown) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
      await client.invalidateQueries({ queryKey: templateKeys.templates });
    }
  };

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog ?? ''} ${styles.wide ?? ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) {
          onClose();
        }
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {t('templates.manager.title')}
      </h2>
      <p className={styles.question}>{t('templates.manager.message')}</p>
      <div className={styles.split}>
        <div>
          <p className={styles.label}>{t('templates.manager.templates')}</p>
          <ul
            className={styles.sources}
            role="listbox"
            aria-label={t('templates.manager.templates')}
          >
            {list.map((row) => (
              <li
                key={row.key}
                role="option"
                tabIndex={0}
                aria-selected={row.key === chosen}
                className={styles.source}
                onClick={() => {
                  setChosen(row.key);
                }}
                onKeyDown={(event) => {
                  if (event.key === ' ' || event.key === 'Enter') {
                    event.preventDefault();
                    setChosen(row.key);
                  }
                }}
              >
                {row.name}
              </li>
            ))}
          </ul>
          <div className={own.managerButtons}>
            <button
              type="button"
              className={styles.button}
              disabled={saving}
              onClick={() => fileInput.current?.click()}
            >
              {t('templates.manager.add')}
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={selected === undefined || saving}
              onClick={() => {
                if (selected !== undefined) {
                  setRows(list.filter((row) => row.key !== selected.key));
                  if (selected.stored) {
                    setRemoved([...removed, selected.key]);
                  }
                  setChosen(undefined);
                }
              }}
            >
              {t('templates.manager.remove')}
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept=".architemplate"
            hidden
            aria-label={t('templates.manager.add')}
            onChange={(event) => {
              const [picked] = event.currentTarget.files ?? [];
              event.currentTarget.value = '';
              if (picked !== undefined) {
                const key = `file:${String(Date.now())}:${picked.name}`;
                setRows([
                  ...list,
                  {
                    key,
                    stored: false,
                    name: picked.name.replace(/\.architemplate$/i, ''),
                    description: '',
                    source: picked.name,
                    file: picked,
                  },
                ]);
                setChosen(key);
              }
            }}
          />
        </div>
        <div className={styles.form}>
          <label className={styles.row}>
            <span>{t('templates.manager.name')}</span>
            <input
              type="text"
              disabled={selected === undefined}
              value={selected?.name ?? ''}
              onChange={(event) => {
                // An emptied name is not taken (TemplateManagerDialog's modify listener).
                if (event.currentTarget.value.trim() !== '') {
                  edit({ name: event.currentTarget.value });
                }
              }}
            />
          </label>
          <label className={styles.row}>
            <span>{t('templates.manager.description')}</span>
            <textarea
              rows={5}
              disabled={selected === undefined}
              value={selected?.description ?? ''}
              onChange={(event) => {
                if (event.currentTarget.value.trim() !== '') {
                  edit({ description: event.currentTarget.value });
                }
              }}
            />
          </label>
          <label className={styles.row}>
            <span>{t('templates.manager.file')}</span>
            <input
              type="text"
              readOnly
              disabled={selected === undefined}
              value={selected?.source ?? ''}
            />
          </label>
          {selected?.stored === true ? (
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                void fetch(templateExportUrl(selected.key))
                  .then(async (response) => {
                    if (!response.ok) {
                      throw new Error(t('templates.manager.downloadFailed'));
                    }
                    download(await response.blob(), `${selected.name || 'template'}.architemplate`);
                  })
                  .catch((error: unknown) => {
                    setFailure(error instanceof Error ? error.message : String(error));
                  });
              }}
            >
              {t('templates.manager.download')}
            </button>
          ) : null}
        </div>
      </div>
      {failure === undefined ? null : (
        <p role="alert" className={own.problem}>
          {t('templates.manager.failed', { message: failure })}
        </p>
      )}
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.button}
          disabled={saving}
          onClick={() => void apply()}
        >
          {t('templates.manager.ok')}
        </button>
        <button type="button" className={styles.button} disabled={saving} onClick={onClose}>
          {t('templates.manager.cancel')}
        </button>
      </div>
    </dialog>
  );
}
