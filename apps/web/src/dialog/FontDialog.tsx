// The font dialog of Archi's FontChooser (archi-master/com.archimatetool.editor/src/com/
// archimatetool/editor/ui/components/FontChooser.java), which opens SWT's FontDialog with the font
// and its colour and applies both: a font, a size, bold and italic, and a colour, with a sample.
// SWT's dialog is a platform widget; this one offers the fonts that a browser has on most systems,
// and any other name can be typed. OK applies, Cancel or Escape closes without a change.

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDialogBackLayer } from '../shells/backLayers.tsx';
import styles from './ConfirmDialog.module.css';

/** The fonts offered in the list; any other installed font can be typed. */
const FONT_NAMES = [
  'Segoe UI',
  'Arial',
  'Calibri',
  'Cambria',
  'Candara',
  'Consolas',
  'Courier New',
  'Georgia',
  'Helvetica',
  'Lucida Grande',
  'Sans',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana',
];

export interface FontChoice {
  readonly name: string;
  readonly height: number;
  readonly bold: boolean;
  readonly italic: boolean;
  /** The colour as `#rrggbb`. */
  readonly colour: string;
}

export interface FontDialogProps {
  readonly font: FontChoice;
  readonly onChoose: (font: FontChoice) => void;
  readonly onCancel: () => void;
}

export function FontDialog({ font, onChoose, onCancel }: FontDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useDialogBackLayer(dialog);
  const first = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const listId = useId();
  const [name, setName] = useState(font.name);
  const [height, setHeight] = useState(String(font.height));
  const [bold, setBold] = useState(font.bold);
  const [italic, setItalic] = useState(font.italic);
  const [colour, setColour] = useState(font.colour);
  const size = Number(height);
  const valid = name.trim() !== '' && !name.includes('|') && Number.isFinite(size) && size > 0;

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
    first.current?.focus();
    first.current?.select();
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  // The keys of the dialog's texts are built from their names.
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => translate(`properties.component.fontDialog.${key}`);
  const choose = () => {
    if (valid) {
      onChoose({ name: name.trim(), height: size, bold, italic, colour: colour.toLowerCase() });
    }
  };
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
        // The keys stay in the dialog, as in ConfirmDialog.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          choose();
        }
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {c('title')}
      </h2>
      <div className={styles.form}>
        <label className={styles.row}>
          <span>{c('family')}</span>
          <input
            ref={first}
            list={listId}
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
            }}
          />
          <datalist id={listId}>
            {FONT_NAMES.map((each) => (
              <option key={each} value={each} />
            ))}
          </datalist>
        </label>
        <label className={styles.row}>
          <span>{c('size')}</span>
          <input
            type="number"
            min={1}
            max={200}
            step={0.5}
            value={height}
            onChange={(event) => {
              setHeight(event.currentTarget.value);
            }}
          />
        </label>
        <label className={styles.row}>
          <span />
          <span>
            <input
              type="checkbox"
              checked={bold}
              onChange={(event) => {
                setBold(event.currentTarget.checked);
              }}
            />{' '}
            {c('bold')}
          </span>
        </label>
        <label className={styles.row}>
          <span />
          <span>
            <input
              type="checkbox"
              checked={italic}
              onChange={(event) => {
                setItalic(event.currentTarget.checked);
              }}
            />{' '}
            {c('italic')}
          </span>
        </label>
        <label className={styles.row}>
          <span>{c('colour')}</span>
          <input
            type="color"
            value={colour}
            onChange={(event) => {
              setColour(event.currentTarget.value);
            }}
          />
        </label>
        <div className={styles.row}>
          <span>{c('sample')}</span>
          <span
            className={styles.sample}
            style={{
              fontFamily: `"${name}"`,
              fontSize: valid ? `${String(size)}pt` : undefined,
              fontWeight: bold ? 'bold' : 'normal',
              fontStyle: italic ? 'italic' : 'normal',
              color: colour,
            }}
          >
            {c('sampleText')}
          </span>
        </div>
      </div>
      <div className={styles.buttons}>
        <button type="button" className={styles.button} disabled={!valid} onClick={choose}>
          {c('ok')}
        </button>
        <button type="button" className={styles.button} onClick={onCancel}>
          {c('cancel')}
        </button>
      </div>
    </dialog>
  );
}
