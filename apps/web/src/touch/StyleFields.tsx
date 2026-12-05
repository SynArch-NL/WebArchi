// The Style of the selected components in the touch shell (touch-shell-plan §2.5 and §2.7, #175):
// the controls that both shells share (`views/styleControls.ts`), after Archi's property sections
// of a selected figure, drawn for a finger. The details sheet shows them in its `Style` tab:
// - Appearance: the colours, with "Default" and a section's own choices such as "Derive from fill
//   colour"; the gradient, the opacities, the line's width and style, the borders; the text's
//   alignment and position as buttons side by side; the font with the font dialog; a connection's
//   label and arrows;
// - Label: the label expression with WebArchi's preview of the label it gives;
// - Figure: the element's two figures as their previews;
// - Image: Show Icon, the image's source, the image chosen from the gallery with its preview, and
//   its position; an image object's own image.
// Each control applies its edit to every selected component that has it, as one command; a typed
// number or the font dialog applies at the versions shown when it began.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ViewContent } from '@webarchi/app-api-client';
import { imageUrl } from '../api/queries.ts';
import { FontDialog } from '../dialog/FontDialog.tsx';
import { ImageGalleryDialog } from '../dialog/ImageGalleryDialog.tsx';
import { useEditingActions, useEditingRevision } from '../editing/EditingContext.tsx';
import { expressionOf } from '../model/labelPreview.ts';
import { formatSelection } from '../views/componentEdits.ts';
import { figurePreview } from '../views/figurePreview.ts';
import {
  labelExpressionEdit,
  styleSections,
  useAppearanceStyle,
  useFigureStyle,
  useImageObjectStyle,
  useImageStyle,
  type ColourStyle,
  type FigureStyle,
  type ImageStyle,
  type StyleControl,
} from '../views/styleControls.ts';
import { cls } from './classes.ts';
import { LabelExpression } from './ObjectDetails.tsx';
import { Check, Choice, Field, NumberInput, Section } from './ObjectFields.tsx';

/** A label of the classic panel without its colon. */
const plain = (text: string) => text.replace(/:$/, '');

/**
 * A colour: the swatch opens the device's colour picker, whose choice applies when it differs from
 * the colour shown; "Default" and the section's own choices below it.
 */
function ColourField({ control, readOnly }: { control: ColourStyle; readOnly: boolean }) {
  const { t } = useTranslation();
  const { revision } = useEditingRevision();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const colour = control.value ?? control.shown;
  // The picker reports a choice when it closes; React's onChange would report every move.
  const current = useRef({ colour, onColour: control.onColour });
  current.current = { colour, onColour: control.onColour };
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    const changed = () => {
      const chosen = element.value.toLowerCase();
      if (chosen !== current.current.colour?.toLowerCase()) {
        current.current.onColour(chosen);
      }
    };
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('change', changed);
    };
  }, []);
  // Not a controlled input, as React would set its value back while the picker is open; the
  // colour shown follows the stored one when that changes, and after an edit that was not made,
  // which leaves it as it was.
  useEffect(() => {
    if (picker.current !== null) {
      picker.current.value = colour ?? '#000000';
    }
  }, [colour, revision]);
  const label = plain(control.label);
  return (
    <Field label={label} htmlFor={id}>
      <div className={cls('colourRow')}>
        <input
          ref={picker}
          id={id}
          type="color"
          className={cls('swatch')}
          data-blank={colour === undefined ? 'true' : undefined}
          disabled={readOnly || control.disabled}
          defaultValue={colour ?? '#000000'}
        />
        <span className={cls('rowText')}>
          {control.text ?? control.value ?? t('properties.component.default')}
        </span>
        {control.defaultItem ? (
          <button
            type="button"
            className={cls('fieldSwitch')}
            aria-label={t('touch.style.defaultOf', { label })}
            disabled={readOnly || control.disabled || control.value === null}
            onClick={() => {
              control.onColour(null);
            }}
          >
            {t('touch.style.default')}
          </button>
        ) : null}
      </div>
      {control.extra.map((item) => (
        <Check
          key={item.id}
          label={item.label}
          checked={item.checked}
          disabled={readOnly}
          onChange={() => {
            control.onExtra(item.id);
          }}
        />
      ))}
    </Field>
  );
}

/** The two figures of an element class, as their previews; the chosen one is pressed. */
function FigureField({ control, readOnly }: { control: FigureStyle; readOnly: boolean }) {
  const label = plain(control.label);
  return (
    <Field label={label}>
      <div className={cls('segments')} role="radiogroup" aria-label={label}>
        {control.options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === control.value}
            aria-label={option.label}
            className={cls('segment', 'figureChoice')}
            disabled={readOnly}
            onClick={() => {
              control.onValue(option.value);
            }}
          >
            <img src={figurePreview(control.elementClass, option.value)} alt="" draggable={false} />
          </button>
        ))}
      </div>
    </Field>
  );
}

/** An image: its preview, `Choose…`, which opens the gallery, and `Remove Image`. */
function ImageField({
  modelId,
  control,
  readOnly,
}: {
  modelId: string;
  control: ImageStyle;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const shown = control.preview?.shown;
  return (
    <Field label={plain(control.label)}>
      {control.preview === undefined ? null : (
        <div className={cls('imagePreview')} data-testid="image-preview">
          {shown === undefined ? (
            <span className={cls('muted')}>{t('touch.style.noImage')}</span>
          ) : (
            <img src={imageUrl(modelId, shown)} alt={shown} draggable={false} />
          )}
        </div>
      )}
      <div className={cls('colourRow')}>
        <button
          type="button"
          className={cls('segment')}
          disabled={readOnly || control.disabled}
          onClick={() => {
            setOpen(true);
          }}
        >
          {t('touch.style.chooseImage')}
        </button>
        <button
          type="button"
          className={cls('segment')}
          disabled={readOnly || control.disabled || control.path === null}
          onClick={() => {
            control.onImage(null);
          }}
        >
          {t('touch.style.removeImage')}
        </button>
      </div>
      {open ? (
        <ImageGalleryDialog
          modelId={modelId}
          current={control.path}
          onCancel={() => {
            setOpen(false);
          }}
          onChoose={(choice) => {
            setOpen(false);
            if (choice.kind !== 'stored' || choice.path !== control.path) {
              control.onImage(choice);
            }
          }}
        />
      ) : null}
    </Field>
  );
}

/** A control of the style, as the touch shell draws it; a reader's is read-only. */
export function StyleField({
  modelId,
  control,
  readOnly = false,
}: {
  modelId: string;
  control: StyleControl;
  readOnly?: boolean;
}) {
  switch (control.kind) {
    case 'colour':
      return <ColourField control={control} readOnly={readOnly} />;
    case 'choice':
      return control.few ? (
        <Field label={plain(control.label)}>
          <div className={cls('segments')} role="group" aria-label={plain(control.label)}>
            {control.options.map((option) => (
              <button
                key={option.value}
                type="button"
                className={cls('segment')}
                aria-pressed={option.value === control.value}
                disabled={readOnly || control.disabled}
                onClick={() => {
                  if (option.value !== control.value) {
                    control.onValue(option.value);
                  }
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </Field>
      ) : (
        <Choice
          label={plain(control.label)}
          value={String(control.value)}
          options={control.options.map((option) => ({
            value: String(option.value),
            label: option.label,
          }))}
          disabled={readOnly || control.disabled}
          onChange={(chosen) => {
            const value = Number(chosen);
            if (value !== control.value) {
              control.onValue(value);
            }
          }}
        />
      );
    case 'number':
      return (
        <NumberInput
          label={plain(control.label)}
          value={control.value}
          min={control.min}
          max={control.max}
          step={control.step}
          version={undefined}
          readOnly={readOnly}
          onStart={control.onDraft}
          onCommit={(value) => {
            control.onValue(value);
          }}
        />
      );
    case 'check':
      return (
        <Check
          label={plain(control.label)}
          checked={control.checked}
          disabled={readOnly}
          onChange={control.onChecked}
        />
      );
    case 'checks':
      return (
        <Section heading={plain(control.label)}>
          {control.items.map((item) => (
            <Check
              key={item.id}
              label={plain(item.label)}
              checked={item.checked}
              disabled={readOnly}
              onChange={item.onChecked}
            />
          ))}
        </Section>
      );
    case 'font':
      return <FontField control={control} readOnly={readOnly} />;
    case 'figure':
      return <FigureField control={control} readOnly={readOnly} />;
    case 'image':
      return <ImageField modelId={modelId} control={control} readOnly={readOnly} />;
  }
}

function FontField({
  control,
  readOnly,
}: {
  control: Extract<StyleControl, { kind: 'font' }>;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const label = plain(control.label);
  return (
    <Field label={label}>
      <div className={cls('colourRow')}>
        <button
          type="button"
          className={cls('segment')}
          aria-label={t('touch.style.chooseFont', { font: control.text })}
          disabled={readOnly}
          onClick={control.onOpen}
        >
          {control.text}
        </button>
        <button
          type="button"
          className={cls('fieldSwitch')}
          aria-label={t('touch.style.defaultOf', { label })}
          disabled={readOnly || control.isDefault}
          onClick={control.onDefault}
        >
          {t('touch.style.default')}
        </button>
      </div>
    </Field>
  );
}

/** The `Style` tab of the details sheet: the style of every selected component. */
export function StyleDetails({
  modelId,
  content,
  ids,
}: {
  modelId: string;
  content: ViewContent;
  /** The selected components, the shown one first. */
  ids: readonly string[];
}) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  const selection = useMemo(() => formatSelection(content, ids), [content, ids]);
  const sections = styleSections(selection);
  const appearance = useAppearanceStyle(selection);
  const figure = useFigureStyle(selection);
  const image = useImageStyle(
    selection,
    modelId,
    (conceptId) => content.concepts.find((each) => each.id === conceptId)?.specializationImage,
  );
  const imageObject = useImageObjectStyle(selection, modelId);
  const [first] = selection.components;
  if (first === undefined) {
    return null;
  }
  return (
    <>
      {sections.imageObject && imageObject !== undefined ? (
        <StyleField modelId={modelId} control={imageObject} />
      ) : null}
      <Section heading={t('touch.style.appearance')}>
        {appearance.controls.map((control) => (
          <StyleField key={control.id} modelId={modelId} control={control} />
        ))}
      </Section>
      {sections.label ? (
        <Section heading={t('touch.style.label')}>
          <LabelExpression
            modelId={modelId}
            id={`${first.id}-label`}
            expression={expressionOf(first.component)}
            version={selection.versions}
            readOnly={false}
            preview={{ kind: 'component', viewId: selection.viewId, componentId: first.id }}
            onCommit={(expression, versions) => {
              const edit = labelExpressionEdit(selection, expression, versions, t);
              if (edit !== undefined) {
                void run(edit.label, edit.operation);
              }
            }}
          />
        </Section>
      ) : null}
      {sections.figure && figure !== undefined ? (
        <Section heading={t('touch.style.figure')}>
          <StyleField modelId={modelId} control={figure} />
        </Section>
      ) : null}
      {sections.image && image.length > 0 ? (
        <Section heading={t('touch.style.image')}>
          {image.map((control) => (
            <StyleField key={control.id} modelId={modelId} control={control} />
          ))}
        </Section>
      ) : null}
      {appearance.fontDialog === undefined ? null : (
        <FontDialog
          font={appearance.fontDialog.font}
          onCancel={appearance.fontDialog.cancel}
          onChoose={appearance.fontDialog.choose}
        />
      )}
    </>
  );
}
