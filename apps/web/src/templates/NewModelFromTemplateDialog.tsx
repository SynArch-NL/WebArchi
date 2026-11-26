// Archi's "New Model From Template" (com.archimatetool.templates/…/wizard/
// NewModelFromTemplateWizardPage.java, impl/wizard/NewArchimateModelFromTemplateWizard.java and
// …WizardPage.java; Archi's own code, MIT), as one dialog: "New ArchiMate Model", "Choose a
// Template for your Model"; on the left "Templates" with Open... and Manage..., and "My Templates"
// with All; on the right the gallery of the templates by name with their key thumbnails, a slider
// for their size (64 to 480 in steps of 8, 120 to begin with), and below it the bold name and the
// description of the template chosen. Moving the pointer across a thumbnail shows the template's
// other thumbnails in turn, one per 6 pixels. A double click, Enter in the gallery, or Create
// makes the model, which opens; Open... makes one from an .architemplate file, without keeping
// the template.
// Where WebArchi differs (the refinement of iteration 17): the templates are those of the dataset,
// without Archi's categories and its installed template, so "My Templates" holds All only; the
// model opens in its workbench, which renames it at once, as Archi edits its name in the tree.

import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { useDialogBackLayer } from '../shells/backLayers.tsx';
import styles from '../dialog/ConfirmDialog.module.css';
import own from './TemplateDialogs.module.css';
import { thumbnailUrl, useTemplates } from './templatesApi.ts';

/** The pixels that the pointer moves for the next thumbnail (mouse_movement_factor). */
const SCRUB_STEP = 6;

export interface NewModelFromTemplateDialogProps {
  readonly busy: boolean;
  /** Creates the model from the stored template. */
  readonly onCreate: (templateId: string) => void;
  /** Creates the model from an .architemplate file. */
  readonly onOpenFile: (file: File) => void;
  readonly onManage: () => void;
  readonly onCancel: () => void;
}

export function NewModelFromTemplateDialog({
  busy,
  onCreate,
  onOpenFile,
  onManage,
  onCancel,
}: NewModelFromTemplateDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useDialogBackLayer(dialog);
  const file = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const templates = useTemplates();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [size, setSize] = useState(120);
  /** The thumbnail that the pointer shows of a template, and where it was last. */
  const [scrub, setScrub] = useState<{ id: string; index: number; x: number } | undefined>();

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

  const items = templates.data?.items ?? [];
  // The first template is chosen to begin with (updateGallery).
  const current = items.find((item) => item.id === chosen) ?? items[0];
  const create = () => {
    if (current !== undefined && !busy) {
      onCreate(current.id);
    }
  };
  const openFile = () => {
    file.current?.click();
  };

  /** The thumbnail of a template that the gallery shows: its key thumbnail, or the one scrubbed to. */
  const shown = (item: (typeof items)[number]): number | undefined => {
    if (scrub?.id === item.id && item.thumbnails.length > 1) {
      return item.thumbnails[scrub.index];
    }
    return item.keyThumbnail !== undefined && item.thumbnails.includes(item.keyThumbnail)
      ? item.keyThumbnail
      : undefined;
  };
  const onMove = (item: (typeof items)[number], event: MouseEvent) => {
    const count = item.thumbnails.length;
    if (count <= 1) {
      return;
    }
    const x = event.clientX;
    if (scrub?.id !== item.id) {
      const key = item.keyThumbnail === undefined ? 0 : item.thumbnails.indexOf(item.keyThumbnail);
      setScrub({ id: item.id, index: Math.max(0, key), x });
      return;
    }
    if (x < scrub.x - SCRUB_STEP) {
      setScrub({ id: item.id, index: (scrub.index - 1 + count) % count, x });
    } else if (x > scrub.x + SCRUB_STEP) {
      setScrub({ id: item.id, index: (scrub.index + 1) % count, x });
    }
  };

  return (
    <dialog
      ref={dialog}
      className={`${styles.dialog ?? ''} ${styles.wide ?? ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        } else if (event.key === 'Enter') {
          const target = event.target instanceof HTMLElement ? event.target : undefined;
          // Enter on a template creates from that template, which it chooses first.
          const focused = target?.closest<HTMLElement>('[data-template]')?.dataset.template;
          if (focused !== undefined) {
            event.preventDefault();
            setChosen(focused);
            if (!busy) {
              onCreate(focused);
            }
          }
        }
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {t('templates.newModel.title')}
      </h2>
      <p className={styles.question}>{t('templates.newModel.message')}</p>
      <div className={styles.split}>
        <div>
          <p className={styles.label}>{t('templates.newModel.templates')}</p>
          <ul className={styles.sources} aria-label={t('templates.newModel.templates')}>
            <li className={styles.source}>
              <button type="button" className={own.linkButton} onClick={openFile}>
                {t('templates.newModel.open')}
              </button>
            </li>
            <li className={styles.source}>
              <button type="button" className={own.linkButton} onClick={onManage}>
                {t('templates.newModel.manage')}
              </button>
            </li>
          </ul>
          <p className={styles.label}>{t('templates.newModel.myTemplates')}</p>
          <ul
            className={styles.sources}
            role="listbox"
            aria-label={t('templates.newModel.myTemplates')}
          >
            <li role="option" aria-selected className={styles.source} tabIndex={0}>
              {t('templates.newModel.all')}
            </li>
          </ul>
          <input
            ref={file}
            type="file"
            accept=".architemplate"
            hidden
            aria-label={t('templates.newModel.openTitle')}
            onChange={(event) => {
              const [picked] = event.currentTarget.files ?? [];
              event.currentTarget.value = '';
              if (picked !== undefined) {
                onOpenFile(picked);
              }
            }}
          />
        </div>
        <div>
          {templates.isPending ? (
            <p>{t('templates.newModel.loading')}</p>
          ) : templates.isError ? (
            <p role="alert">{t('templates.newModel.failed')}</p>
          ) : items.length === 0 ? (
            <p>{t('templates.newModel.none')}</p>
          ) : (
            <div
              className={own.gallery}
              role="listbox"
              aria-label={t('templates.newModel.gallery')}
            >
              {items.map((item) => {
                const number = shown(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={item.id === current?.id}
                    data-template={item.id}
                    className={own.item}
                    style={{ width: size }}
                    onClick={() => {
                      setChosen(item.id);
                    }}
                    onDoubleClick={() => {
                      setChosen(item.id);
                      if (!busy) {
                        onCreate(item.id);
                      }
                    }}
                    onMouseMove={(event) => {
                      onMove(item, event);
                    }}
                    onMouseLeave={() => {
                      setScrub(undefined);
                    }}
                  >
                    <span className={own.picture} style={{ width: size, height: size }}>
                      {number === undefined ? (
                        <span className={own.noThumbnail} aria-hidden="true" />
                      ) : (
                        <img src={thumbnailUrl(item.id, number)} alt="" draggable={false} />
                      )}
                    </span>
                    <span className={own.name}>{item.name}</span>
                  </button>
                );
              })}
            </div>
          )}
          <label className={styles.row}>
            <span>{t('templates.newModel.size')}</span>
            <input
              type="range"
              min={64}
              max={480}
              step={8}
              value={size}
              onChange={(event) => {
                setSize(Number(event.currentTarget.value));
              }}
            />
          </label>
          <div className={own.description} aria-live="polite">
            {current === undefined ? null : (
              <>
                <strong>{current.name}</strong>
                {current.description === '' ? null : (
                  <p className={own.descriptionText}>{current.description}</p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.button}
          disabled={current === undefined || busy}
          onClick={create}
        >
          {t('templates.newModel.create')}
        </button>
        <button type="button" className={styles.button} onClick={onCancel}>
          {t('templates.newModel.cancel')}
        </button>
      </div>
    </dialog>
  );
}
