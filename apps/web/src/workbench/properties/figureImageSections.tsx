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
// The image chooser serves the Main tab of an image object too (DiagramModelImageSection).
// Uploading an image waits for iteration 15.

import { buildScene, sceneSvgDocument, figurePreviewView } from '@webarchi/notation';
import { DEFAULT_NAMES, readFormat } from '@webarchi/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { imageUrl } from '../../api/queries.ts';
import { ImageGalleryDialog } from '../../dialog/ImageGalleryDialog.tsx';
import { textMeasure } from '../views/textMeasure.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { ChoiceControl, MenuButton } from './formatControls.tsx';
import { everyHas, useFormatEdit, type FormatSelection } from './formatSections.tsx';
import styles from './PropertiesPanel.module.css';
import { Field } from './sections.tsx';

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

const previews = new Map<string, string>();

/** A preview of a figure as an image of its SVG drawing, made once per page. */
export function figurePreview(elementClass: string, figure: number): string {
  const key = `${elementClass}:${String(figure)}`;
  const known = previews.get(key);
  if (known !== undefined) {
    return known;
  }
  const { view, concepts } = figurePreviewView(
    elementClass,
    figure,
    TYPE_NAMES[elementClass] ?? elementClass,
  );
  const { markup } = sceneSvgDocument(buildScene(view, concepts, textMeasure()));
  const preview = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  previews.set(key, preview);
  return preview;
}

/** The Figure tab: the two figures of the selected objects' element class. */
export function FigureTab({ selection }: { selection: FormatSelection }) {
  const { t } = useTranslation();
  const edit = useFormatEdit(selection);
  const [first] = selection.components;
  const elementClass = first?.kind.conceptType;
  if (
    first === undefined ||
    elementClass === undefined ||
    // DiagramFigureTypeSection hides the previews for objects of different element classes.
    !selection.components.every(({ kind }) => kind.conceptType === elementClass)
  ) {
    return null;
  }
  const chosen = readFormat(first.component, first.kind, 'figure') ?? 0;
  const label = t('properties.component.figureType');
  return (
    <Field label={label}>
      <span className={styles.figures} role="radiogroup" aria-label={label.replace(/:$/, '')}>
        {[0, 1].map((figure) => (
          <button
            key={figure}
            type="button"
            role="radio"
            aria-checked={figure === chosen}
            aria-label={(t as unknown as (key: string) => string)(
              `properties.component.figureTypes.${String(figure)}`,
            )}
            className={styles.figure}
            onClick={() => {
              if (figure !== chosen) {
                edit(t('editing.labels.figureType'), { figure });
              }
            }}
          >
            <img src={figurePreview(elementClass, figure)} alt="" draggable={false} />
          </button>
        ))}
      </span>
    </Field>
  );
}

/**
 * The image of an object (ImageChooserSection): "Choose..." opens the gallery of the model's
 * images, and its menu removes the image.
 */
export function ImageChooser({
  label,
  path,
  disabled = false,
  onImage,
}: {
  label: string;
  path: string | null;
  disabled?: boolean;
  onImage: (path: string | null) => void;
}) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const [open, setOpen] = useState(false);
  const c = (key: string) => (t as unknown as (key: string) => string)(`properties.image.${key}`);
  return (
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
          onChoose={(chosen) => {
            setOpen(false);
            if (chosen !== path) {
              onImage(chosen);
            }
          }}
        />
      ) : null}
    </Field>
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
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const edit = useFormatEdit(selection);
  const [first] = selection.components;
  if (first === undefined) {
    return null;
  }
  const has = (name: Parameters<typeof everyHas>[1]) => everyHas(selection, name);
  const value = <Name extends Parameters<typeof readFormat>[2]>(name: Name) =>
    readFormat(first.component, first.kind, name);
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => translate(`properties.component.${key}`);
  const i = (key: string) => translate(`properties.image.${key}`);
  const label = (key: string) => translate(`editing.labels.${key}`);
  const element = first.kind.eClass === 'DiagramModelArchimateObject';
  const ownImage = value('imagePath');
  // An element's image comes from its specialization unless its source is its own.
  const fromSpecialization = element && (value('imageSource') ?? 0) === 0;
  const conceptId = first.component.archimateElement;
  const shown = fromSpecialization
    ? typeof conceptId === 'string'
      ? specializationImage(conceptId)
      : undefined
    : (ownImage ?? undefined);
  const numbered = (key: string, values: readonly number[]) =>
    values.map((each) => ({ value: each, label: c(`${key}.${String(each)}`) }));
  return (
    <>
      {has('iconVisible') ? (
        <ChoiceControl
          label={c('showIcon')}
          value={value('iconVisible') ?? 0}
          options={numbered('iconVisibility', [0, 1, 2])}
          onValue={(iconVisible) => {
            edit(label('showIcon'), { iconVisible });
          }}
        />
      ) : null}
      {has('imageSource') ? (
        <ChoiceControl
          label={i('source')}
          value={value('imageSource') ?? 0}
          options={numbered('imageSources', [0, 1])}
          onValue={(imageSource) => {
            edit(label('imageSource'), { imageSource });
          }}
        />
      ) : null}
      {has('imagePath') ? (
        <>
          <Field label={i('preview')}>
            <span className={styles.imagePreview}>
              {shown === undefined ? null : (
                <img src={imageUrl(modelId, shown)} alt={shown} draggable={false} />
              )}
            </span>
          </Field>
          <ImageChooser
            label={element ? i('customImage') : i('image')}
            path={ownImage}
            disabled={fromSpecialization}
            onImage={(imagePath) => {
              edit(label(imagePath === null ? 'clearImage' : 'setImage'), { imagePath });
            }}
          />
        </>
      ) : null}
      {has('imagePosition') ? (
        <ChoiceControl
          label={c('imagePosition')}
          value={value('imagePosition') ?? 2}
          options={numbered('imagePositions', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])}
          onValue={(imagePosition) => {
            edit(label('imagePosition'), { imagePosition });
          }}
        />
      ) : null}
    </>
  );
}
