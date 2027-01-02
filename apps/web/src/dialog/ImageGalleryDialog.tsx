// The image gallery of Archi's ImageManagerDialog (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/propertysections/ImageManagerDialog.java): "My Images", "Choose an Image";
// on the left the models to choose from and "Open from File...", on the right the images of the
// model chosen, the smallest first, with a slider for the size of the thumbnails (64 to 256 in steps
// of 8, 120 to begin with) and the current image chosen. A click chooses, a double click or Enter on
// a thumbnail confirms it, and Enter elsewhere is OK; a focused button (OK, Cancel) does what it
// does. "Open from File..." picks a file of the formats of Archi's file dialog.
// Where WebArchi differs (the refinement of iteration 15): the models are the open model and the
// other models of the library, where Archi lists the open models that hold images; the open model
// shows every image it holds, used or not, and Delete takes one that no object uses, which Archi
// leaves to its save. Delete is an edit of its own, so a dialog whose Cancel changes nothing, such
// as the Specializations Manager, opens the gallery without it.

import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { imageUrl, modelImagesQuery, useModel, useModels } from '../api/queries.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import type { ImageChoice } from '../editing/imageChoice.ts';
import { NotReadAgain, useKept } from '../KeptContent.tsx';
import { UntilRead } from '../UntilRead.tsx';
import styles from './ConfirmDialog.module.css';
import { useModalDialog } from './useModalDialog.ts';

/** The files that Archi's dialog offers (ImageManagerDialog.handleOpenAction). */
const IMAGE_FILES = '.png,.jpg,.jpeg,.gif,.tif,.tiff,.bmp,.ico,.svg';

export interface ImageGalleryDialogProps {
  readonly modelId: string;
  /** The image that the object shows now, chosen to begin with. */
  readonly current: string | null;
  readonly onChoose: (choice: ImageChoice) => void;
  readonly onCancel: () => void;
  /** Whether Delete is offered for an image of the open model that no object uses. */
  readonly deletable?: boolean;
}

export function ImageGalleryDialog({
  modelId,
  current,
  onChoose,
  onCancel,
  deletable = true,
}: ImageGalleryDialogProps) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  const file = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const models = useModels();
  const model = useModel(modelId);
  const [source, setSource] = useState(modelId);
  const images = useQuery(modelImagesQuery(source));
  const { failed, unanswered } = panelReads(images);
  const kept = useKept(unanswered);
  const [chosen, setChosen] = useState<string | null>(current);
  const [size, setSize] = useState(120);

  const c = (key: string, values?: Record<string, string>) =>
    (t as unknown as (key: string, values?: Record<string, string>) => string)(
      `properties.image.${key}`,
      values,
    );
  const choose = (path: string) => {
    if (!kept) {
      onChoose(
        source === modelId ? { kind: 'stored', path } : { kind: 'model', modelId: source, path },
      );
    }
  };
  // A list that failed shows none, whatever was read before.
  const items = failed === undefined ? (images.data?.items ?? []) : [];
  const selected = items.find((item) => item.path === chosen);
  /** OK takes a thumbnail that shows, as Archi's does: a model can lack the image of its object. */
  const confirm = () => {
    if (selected !== undefined) {
      choose(selected.path);
    }
  };
  // The open model first, then the library's other models by name.
  const others = (models.data?.items ?? [])
    .filter((other) => other.id !== modelId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const sources = [
    { id: modelId, name: model.data?.name ?? c('thisModel') },
    ...others.map((other) => ({ id: other.id, name: other.name })),
  ];
  const openFile = () => {
    if (!kept) {
      file.current?.click();
    }
  };
  /** Shows the images of a model, with the current image chosen in the open model. */
  const show = (id: string) => {
    if (id !== source) {
      setSource(id);
      setChosen(id === modelId ? current : null);
    }
  };
  /** How many images are being deleted: the gallery stays open, and shows them until they are gone. */
  const [deleting, setDeleting] = useState(0);
  const modal = useModalDialog(onCancel, {
    waits: deleting > 0,
    onKeyDown(event) {
      if (event.key === 'Enter') {
        const target = event.target instanceof HTMLElement ? event.target : undefined;
        const thumbnail = target?.closest<HTMLElement>('[data-path]');
        const fromFile = target?.closest<HTMLElement>('[data-open-file]');
        if (thumbnail != null) {
          // The thumbnail with the focus is the image chosen.
          event.preventDefault();
          choose(thumbnail.dataset.path ?? '');
        } else if (fromFile != null) {
          event.preventDefault();
          openFile();
        } else if (!(target instanceof HTMLButtonElement) && !(target instanceof HTMLLIElement)) {
          // Elsewhere, such as on the slider, Enter is the default button, OK.
          event.preventDefault();
          confirm();
        }
      }
    },
  });
  return (
    <dialog
      {...modal}
      className={`${styles.dialog ?? ''} ${styles.wide ?? ''}`}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className={styles.title}>
        {c('galleryTitle')}
      </h2>
      <p className={styles.question}>{c('galleryMessage')}</p>
      <div className={styles.split}>
        <div>
          <p className={styles.label}>{c('select')}</p>
          <ul className={styles.sources} role="listbox" aria-label={c('select')}>
            {sources.map((each) => (
              <li
                key={each.id}
                role="option"
                tabIndex={0}
                aria-selected={each.id === source}
                className={styles.source}
                onClick={() => {
                  show(each.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === ' ') {
                    event.preventDefault();
                    show(each.id);
                  }
                }}
              >
                {each.name}
              </li>
            ))}
            <li
              role="option"
              tabIndex={0}
              aria-selected={false}
              aria-disabled={kept}
              className={styles.source}
              data-open-file=""
              onClick={openFile}
              onKeyDown={(event) => {
                if (event.key === ' ') {
                  event.preventDefault();
                  openFile();
                }
              }}
            >
              {c('openFromFile')}
            </li>
          </ul>
          {/* Without them the list has the open model alone, as if there were no others. */}
          <UntilRead
            read={models}
            reading={t('library.loading')}
            failed={(message) => t('library.failed', { message })}
          />
          <input
            ref={file}
            type="file"
            accept={IMAGE_FILES}
            hidden
            aria-label={c('openFromFile')}
            onChange={(event) => {
              const [picked] = event.currentTarget.files ?? [];
              event.currentTarget.value = '';
              if (picked !== undefined && !kept) {
                onChoose({ kind: 'file', file: picked });
              }
            }}
          />
        </div>
        <div>
          <label className={styles.row}>
            <span>{c('thumbnailSize')}</span>
            <input
              type="range"
              min={64}
              max={256}
              step={8}
              value={size}
              onChange={(event) => {
                setSize(Number(event.currentTarget.value));
              }}
            />
          </label>
          {images.isPending ? (
            <p>{c('loading')}</p>
          ) : failed !== undefined ? (
            <p role="alert">{c('failed')}</p>
          ) : items.length === 0 ? (
            <p>{c('noImages')}</p>
          ) : (
            <div className={styles.gallery} role="listbox" aria-label={c('galleryTitle')}>
              {items.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  role="option"
                  aria-selected={item.path === chosen}
                  aria-label={item.used ? item.path : c('unusedImage', { path: item.path })}
                  data-path={item.path}
                  title={`${item.path} (${String(item.bytes)} bytes)${item.used ? '' : ` ${c('unused')}`}`}
                  className={styles.thumbnail}
                  style={{ width: size, height: size }}
                  onClick={() => {
                    setChosen(item.path);
                  }}
                  onDoubleClick={() => {
                    choose(item.path);
                  }}
                >
                  <img src={imageUrl(source, item.path)} alt="" draggable={false} />
                </button>
              ))}
            </div>
          )}
          <NotReadAgain dialog unanswered={unanswered} />
        </div>
      </div>
      <div className={styles.buttons}>
        {deletable && source === modelId ? (
          <button
            type="button"
            className={styles.button}
            disabled={kept || selected === undefined || selected.used}
            title={c('deleteHint')}
            onClick={() => {
              if (selected !== undefined && !selected.used) {
                setChosen(null);
                setDeleting((count) => count + 1);
                void run(t('editing.labels.deleteImage'), {
                  type: 'deleteImage',
                  path: selected.path,
                }).finally(() => {
                  setDeleting((count) => count - 1);
                });
              }
            }}
          >
            {c('delete')}
          </button>
        ) : null}
        <button
          type="button"
          className={styles.button}
          disabled={kept || selected === undefined}
          onClick={confirm}
        >
          {c('ok')}
        </button>
        <button type="button" className={styles.button} onClick={onCancel}>
          {c('cancel')}
        </button>
      </div>
    </dialog>
  );
}
