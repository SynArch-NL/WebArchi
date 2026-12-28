// The Figure and Image tabs (iteration 13), rebuilt after Archi's property sections
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/):
// - Figure (DiagramFigureTypeSection): the previews of the element's two figures
//   (FigureImagePreviewFactory), the chosen one outlined; a click sets the figure of every
//   selected object as "Figure Type"; nothing shows when the selection mixes element classes;
// - Image, in the order of Archi's help: Show Icon (IconVisibleSection), the image's source
//   (ImageSourceSection: from the specialization or its own), the preview of the image that the
//   object shows, the image chosen from the model's images (IconSection, ImageChooserSection:
//   "Choose..." with "Remove Image"; for an element only when its image is its own), and its
//   position (IconSection).
// The image chooser serves the Main tab of an image object too (DiagramModelImageSection). An
// image is chosen from the gallery, a file, or another model's images, or dropped on the preview as
// a file (iteration 15, imageChoice.ts). Which controls show, their values, and their edits are both
// shells' (`views/styleControls.ts`); the figures' previews too (`views/figurePreview.ts`).

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { imageUrl } from '../../api/queries.ts';
import { ImageGalleryDialog } from '../../dialog/ImageGalleryDialog.tsx';
import type { ImageChoice } from '../../editing/imageChoice.ts';
import { useKept } from '../../KeptContent.tsx';
import type { FormatSelection } from '../../views/componentEdits.ts';
import { figurePreview } from '../../views/figurePreview.ts';
import { useFigureStyle, useImageStyle } from '../../views/styleControls.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { MenuButton } from '../../menu/MenuButton.tsx';
import { FormatControlView } from './formatControls.tsx';
import styles from './PropertiesPanel.module.css';
import { Field } from './sections.tsx';

/** The Figure tab: the two figures of the selected objects' element class. */
export function FigureTab({ selection }: { selection: FormatSelection }) {
  const figure = useFigureStyle(selection);
  const kept = useKept();
  if (figure === undefined) {
    return null;
  }
  return (
    <Field label={figure.label}>
      <span
        className={styles.figures}
        role="radiogroup"
        aria-label={figure.label.replace(/:$/, '')}
      >
        {figure.options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === figure.value}
            aria-label={option.label}
            className={styles.figure}
            disabled={kept}
            onClick={() => {
              figure.onValue(option.value);
            }}
          >
            <img src={figurePreview(figure.elementClass, option.value)} alt="" draggable={false} />
          </button>
        ))}
      </span>
    </Field>
  );
}

/**
 * The image of an object (ImageChooserSection, IconSection): "Choose..." opens the gallery, and its
 * menu removes the image; with a preview, the preview takes a dropped image file and opens the
 * gallery with a double click, as Archi's does, when the image can be chosen.
 */
export function ImageChooser({
  label,
  path,
  disabled: off = false,
  preview,
  onImage,
}: {
  label: string;
  path: string | null;
  disabled?: boolean;
  /** The image that the object shows, for a preview before the chooser (IconSection). */
  preview?: { readonly shown: string | undefined };
  onImage: (choice: ImageChoice | null) => void;
}) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const disabled = useKept() || off;
  const [open, setOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const c = (key: string) => (t as unknown as (key: string) => string)(`properties.image.${key}`);
  return (
    <>
      {preview === undefined ? null : (
        <Field label={c('preview')}>
          <span
            className={`${styles.imagePreview ?? ''} ${dropping ? (styles.dropping ?? '') : ''}`}
            title={disabled ? undefined : c('previewHint')}
            data-testid="image-preview"
            onDoubleClick={() => {
              if (!disabled) {
                setOpen(true);
              }
            }}
            onDragOver={(event) => {
              if (!disabled && event.dataTransfer.types.includes('Files')) {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
                setDropping(true);
              }
            }}
            onDragLeave={() => {
              setDropping(false);
            }}
            onDrop={(event) => {
              setDropping(false);
              const [file] = event.dataTransfer.files;
              if (disabled || file === undefined) {
                return;
              }
              event.preventDefault();
              onImage({ kind: 'file', file });
            }}
          >
            {preview.shown === undefined ? null : (
              <img src={imageUrl(modelId, preview.shown)} alt={preview.shown} draggable={false} />
            )}
          </span>
        </Field>
      )}
      <Field label={label}>
        <span className={styles.colour}>
          <button
            type="button"
            className={styles.fontButton}
            disabled={disabled}
            aria-label={c('chooseLabel')}
            title={path ?? undefined}
            onClick={() => {
              setOpen(true);
            }}
          >
            {c('choose')}
          </button>
          <MenuButton
            label={c('imageMenu')}
            entries={[
              {
                kind: 'action',
                id: 'remove',
                label: c('remove'),
                disabled: disabled || path === null,
              },
            ]}
            onChoose={() => {
              onImage(null);
            }}
          />
        </span>
        {open ? (
          <ImageGalleryDialog
            modelId={modelId}
            current={path}
            onCancel={() => {
              setOpen(false);
            }}
            onChoose={(choice) => {
              setOpen(false);
              if (choice.kind !== 'stored' || choice.path !== path) {
                onImage(choice);
              }
            }}
          />
        ) : null}
      </Field>
    </>
  );
}

/** The Image tab of the selected objects. */
export function ImageTab({
  selection,
  specializationImage,
}: {
  selection: FormatSelection;
  /** The image of the primary specialization of a concept, by the concept's ID. */
  specializationImage: (conceptId: string) => string | undefined;
}) {
  const controls = useImageStyle(selection, specializationImage);
  return (
    <>
      {controls.map((control) =>
        control.kind === 'image' ? (
          <ImageChooser
            key={control.id}
            label={control.label}
            path={control.path}
            disabled={control.disabled}
            {...(control.preview === undefined ? {} : { preview: control.preview })}
            onImage={control.onImage}
          />
        ) : (
          <FormatControlView key={control.id} control={control} />
        ),
      )}
    </>
  );
}
