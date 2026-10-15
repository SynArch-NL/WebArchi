// The image gallery of Archi's ImageManagerDialog (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/propertysections/ImageManagerDialog.java): "My Images", "Choose an Image",
// the images that the model holds, the smallest first, with a slider for the size of the
// thumbnails (64 to 256 in steps of 8, 120 to begin with) and the current image chosen. A click
// chooses, a double click or Enter on a thumbnail confirms it, and Enter elsewhere is OK; a focused
// button (OK, Cancel) does what it does. WebArchi offers the images of the model that is open;
// "Open from File..." and the images of other open models wait for the upload of iteration 15.

import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { imageUrl, modelImagesQuery } from '../api/queries.ts';
import styles from './ConfirmDialog.module.css';

export interface ImageGalleryDialogProps {
  readonly modelId: string;
  /** The image that the object shows now, chosen to begin with. */
  readonly current: string | null;
  readonly onChoose: (path: string) => void;
  readonly onCancel: () => void;
}

export function ImageGalleryDialog({
  modelId,
  current,
  onChoose,
  onCancel,
}: ImageGalleryDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const images = useQuery(modelImagesQuery(modelId));
  const [chosen, setChosen] = useState<string | null>(current);
  const [size, setSize] = useState(120);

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

  const c = (key: string) => (t as unknown as (key: string) => string)(`properties.image.${key}`);
  const confirm = () => {
    if (chosen !== null) {
      onChoose(chosen);
    }
  };
  const items = images.data?.items ?? [];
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
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        } else if (event.key === 'Enter') {
          const target = event.target instanceof HTMLElement ? event.target : undefined;
          const thumbnail = target?.closest<HTMLElement>('[data-path]');
          if (thumbnail != null) {
            // The thumbnail with the focus is the image chosen.
            event.preventDefault();
            onChoose(thumbnail.dataset.path ?? '');
          } else if (!(target instanceof HTMLButtonElement)) {
            // Elsewhere, such as on the slider, Enter is the default button, OK.
            event.preventDefault();
            confirm();
          }
        }
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {c('galleryTitle')}
      </h2>
      <p className={styles.question}>{c('galleryMessage')}</p>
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
      ) : images.isError ? (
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
              aria-label={item.path}
              data-path={item.path}
              title={`${item.path} (${String(item.bytes)} bytes)`}
              className={styles.thumbnail}
              style={{ width: size, height: size }}
              onClick={() => {
                setChosen(item.path);
              }}
              onDoubleClick={() => {
                onChoose(item.path);
              }}
            >
              <img src={imageUrl(modelId, item.path)} alt="" draggable={false} />
            </button>
          ))}
        </div>
      )}
      <div className={styles.buttons}>
        <button
          type="button"
          className={styles.button}
          disabled={chosen === null}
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
