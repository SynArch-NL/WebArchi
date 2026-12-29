// Archi's "Manage Templates" (com.archimatetool.templates/…/dialog/TemplateManagerDialog.java;
// Archi's own code, MIT): "My Templates", "Manage Templates"; the templates in a table, Add
// Template... for an .architemplate file, Remove, and the Name, Description, and File of the
// template chosen. A name or description emptied is not taken, as in Archi. The changes apply on
// OK and Cancel drops them, as Archi's dialog works on a copy of the collection. An added file is
// stored at once, so that it shows its manifest's name and description as Archi reads them
// (TemplateManager.createTemplate); Cancel deletes it again. An OK that fails part of the way
// keeps what it applied, so that OK again applies only the rest.
// Where WebArchi differs (the refinement of iteration 17): no categories; File is the name of the
// file a template came from, with a download of the template as an .architemplate file; Remove
// deletes the template from the dataset, where Archi takes it out of the collection only; and only
// a template's owner changes or removes it, while every user downloads it (decision 5.16).

import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { laterFailures } from '../api/panelReads.ts';
import { messageOf } from '../api/queries.ts';
import styles from '../dialog/ConfirmDialog.module.css';
import { useModalDialog } from '../dialog/useModalDialog.ts';
import { NotReadAgain } from '../KeptContent.tsx';
import { UntilRead } from '../UntilRead.tsx';
import own from './TemplateDialogs.module.css';
import {
  addTemplateFile,
  TemplateFailure,
  deleteTemplate,
  downloadTemplate,
  templateKeys,
  updateTemplate,
  useTemplates,
} from './templatesApi.ts';

interface Row {
  /** The ID of the stored template. */
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly source: string;
  /** Whether the user may change or remove it: its owner (decision 5.16, ADR-0016). */
  readonly owner: boolean;
}

export function TemplateManagerDialog({ onClose }: { readonly onClose: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const templates = useTemplates();
  const unanswered = laterFailures(templates);
  const kept = unanswered.length > 0;
  const unread = templates.data === undefined;
  const [rows, setRows] = useState<Row[] | undefined>(undefined);
  const [removed, setRemoved] = useState<string[]>([]);
  /** The templates added in this dialog, which Cancel deletes again. */
  const [added, setAdded] = useState<string[]>([]);
  /** The name and description of a template as stored, after the changes applied so far. */
  const stored = useRef(new Map<string, { name: string; description: string }>());
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  /** The name of the template that is being downloaded; the dialog goes on meanwhile. */
  const [downloading, setDownloading] = useState<string | undefined>(undefined);
  /** The last failure, in the words of what failed. */
  const [failure, setFailure] = useState<string | undefined>(undefined);

  // The dialog works on a copy, made once the templates are read.
  const list: Row[] =
    rows ??
    (templates.data?.items ?? []).map((item) => ({
      key: item.id,
      name: item.name,
      description: item.description,
      source: item.source ?? '',
      owner: item.access.owner,
    }));
  const storedOf = (id: string) =>
    stored.current.get(id) ?? templates.data?.items.find((item) => item.id === id);
  const selected = list.find((row) => row.key === chosen);
  const edit = (change: Partial<Pick<Row, 'name' | 'description'>>) => {
    setRows(list.map((row) => (row.key === chosen ? { ...row, ...change } : row)));
  };

  /** Deletes a template; one that is gone already is as good as deleted. */
  const remove = async (id: string) => {
    try {
      await deleteTemplate(id);
    } catch (error: unknown) {
      if (!(error instanceof TemplateFailure && error.status === 404)) {
        throw error;
      }
    }
  };

  const apply = async () => {
    setSaving(true);
    setFailure(undefined);
    const left = [...removed];
    try {
      while (left.length > 0) {
        await remove(left[0] ?? '');
        left.shift();
      }
      for (const row of list) {
        const before = storedOf(row.key);
        if (before === undefined) {
          continue;
        }
        const changes = {
          ...(row.name !== before.name ? { name: row.name } : {}),
          ...(row.description !== before.description ? { description: row.description } : {}),
        };
        if (Object.keys(changes).length > 0) {
          const answer = await updateTemplate(row.key, changes);
          stored.current.set(row.key, { name: answer.name, description: answer.description });
        }
      }
      onClose();
    } catch (error: unknown) {
      setFailure(t('templates.manager.failed', { message: messageOf(error) }));
    } finally {
      setRemoved(left);
      setSaving(false);
      await client.invalidateQueries({ queryKey: templateKeys.templates });
    }
  };

  /** Cancel: the templates added in this dialog are deleted again. */
  const cancel = async () => {
    // Until the manager has gone, so that a further Escape starts no other Cancel.
    setSaving(true);
    try {
      for (const id of added) {
        await remove(id);
      }
    } catch {
      // What could not be deleted stays a template, as an added file in Archi stays on disk.
    }
    // The manager does not wait for the gallery's new read, which can be slow.
    onClose();
    await client.invalidateQueries({ queryKey: templateKeys.templates });
  };

  /** Escape, or back: Cancel, which waits for what is under way. */
  const cancelUnlessSaving = () => {
    if (!saving) {
      void cancel();
    }
  };

  const addFile = async (file: File) => {
    setSaving(true);
    setFailure(undefined);
    try {
      const template = await addTemplateFile(file);
      stored.current.set(template.id, {
        name: template.name,
        description: template.description,
      });
      setAdded([...added, template.id]);
      setRows([
        ...list,
        {
          key: template.id,
          name: template.name,
          description: template.description,
          source: template.source ?? file.name,
          owner: template.access.owner,
        },
      ]);
      setChosen(template.id);
    } catch (error: unknown) {
      setFailure(t('templates.manager.openFailed', { message: messageOf(error) }));
    } finally {
      setSaving(false);
    }
  };

  const save = async (template: Row) => {
    // The file holds the template as stored, so it has the stored name, not one typed here.
    const name = storedOf(template.key)?.name ?? template.name;
    setDownloading(name);
    setFailure(undefined);
    try {
      await downloadTemplate(template.key, name);
    } catch (error: unknown) {
      setFailure(t('templates.manager.downloadFailed', { name, message: messageOf(error) }));
    } finally {
      setDownloading(undefined);
    }
  };

  const modal = useModalDialog(cancelUnlessSaving);

  return (
    <dialog
      {...modal}
      className={`${styles.dialog ?? ''} ${styles.wide ?? ''}`}
      aria-labelledby={titleId}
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
          <UntilRead
            read={templates}
            reading={t('templates.newModel.loading')}
            failed={(message) => t('templates.newModel.failed', { message })}
          />
          <NotReadAgain dialog unanswered={unanswered} />
          <div className={own.managerButtons}>
            <button
              type="button"
              className={styles.button}
              // The copy that a file is added to is made of what was read.
              disabled={kept || unread || saving}
              onClick={() => fileInput.current?.click()}
            >
              {t('templates.manager.add')}
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={kept || selected === undefined || !selected.owner || saving}
              onClick={() => {
                if (selected !== undefined) {
                  setRows(list.filter((row) => row.key !== selected.key));
                  setRemoved([...removed, selected.key]);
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
              if (picked !== undefined && !kept && !unread) {
                void addFile(picked);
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
              readOnly={kept || (selected !== undefined && !selected.owner)}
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
              readOnly={kept || (selected !== undefined && !selected.owner)}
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
          {selected !== undefined && !selected.owner ? (
            <p className={own.problem} role="note">
              {t('templates.manager.notYours')}
            </p>
          ) : null}
          {/* For every template of the list: the app-api lists one to whoever may download it. */}
          {selected === undefined ? null : (
            <button
              type="button"
              className={styles.button}
              disabled={saving || downloading !== undefined}
              onClick={() => void save(selected)}
            >
              {t('templates.manager.download')}
            </button>
          )}
          {downloading === undefined ? null : (
            <p role="status">{t('templates.manager.downloading', { name: downloading })}</p>
          )}
        </div>
      </div>
      {failure === undefined ? null : (
        <p role="alert" className={own.problem}>
          {failure}
        </p>
      )}
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.button}
          disabled={kept || saving}
          onClick={() => void apply()}
        >
          {t('templates.manager.ok')}
        </button>
        <button
          type="button"
          className={styles.button}
          disabled={saving}
          onClick={() => void cancel()}
        >
          {t('templates.manager.cancel')}
        </button>
      </div>
    </dialog>
  );
}
