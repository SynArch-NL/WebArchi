// The cell editor over a label, as both shells edit a name or a note's text in place (Archi's
// LabelDirectEditManager and MultiLineTextDirectEditManager): a text area over the object's bounds
// at the viewport's scale, with the focus and the text selected; Enter commits a name, Ctrl+Enter a
// content, Escape cancels, a blur commits. In the touch shell, back cancels too (#220).

import type { Viewport } from '@webarchi/diagram';
import { toScreen } from '@webarchi/diagram';
import type { LabelEdit } from '@webarchi/editing';
import { fontPixels, parseFont } from '@webarchi/notation';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useBackLayer } from '../shells/backLayers.tsx';
import styles from './LabelEditor.module.css';

export function LabelEditor({
  edit,
  viewport,
  minFontPixels,
  onChange,
  onCommit,
  onCancel,
}: {
  edit: LabelEdit & { value: string };
  viewport: Viewport;
  /**
   * The smallest size of the editor's font, in pixels, which the touch shell asks for: a phone
   * zooms the page into a field with a smaller one. The figure's font at the scale without it.
   */
  minFontPixels?: number;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const field = useRef<HTMLTextAreaElement>(null);
  const ended = useRef(false);
  useEffect(() => {
    const element = field.current;
    if (element !== null) {
      element.focus({ preventScroll: true });
      element.select();
    }
  }, []);
  const end = (commit: boolean) => {
    if (ended.current) {
      return;
    }
    ended.current = true;
    if (commit) {
      onCommit();
    } else {
      onCancel();
    }
  };
  useBackLayer(true, () => {
    end(false);
  });
  const topLeft = toScreen(viewport, { x: edit.bounds.x, y: edit.bounds.y });
  const { k } = viewport;
  const editorFont = parseFont(edit.font);
  const fontSize = Math.max(minFontPixels ?? 0, fontPixels(editorFont) * k);
  // A font larger than the figure's at the scale makes the editor as much larger, so that it shows
  // as much of the text as the figure does.
  const grow = fontSize / (fontPixels(editorFont) * k);
  return (
    <textarea
      ref={field}
      className={styles.labelEditor}
      aria-label={t('views.labelEditor')}
      value={edit.value}
      rows={edit.multiLine ? 3 : 1}
      wrap={edit.multiLine ? 'soft' : 'off'}
      style={{
        left: topLeft.x,
        top: topLeft.y,
        width: Math.max(40, edit.bounds.width * k * grow),
        height: Math.max(
          20,
          (edit.multiLine ? edit.bounds.height : Math.min(edit.bounds.height, 22)) * k * grow,
        ),
        textAlign:
          edit.textAlignment === 1 ? 'left' : edit.textAlignment === 4 ? 'right' : 'center',
        // The figure's font at the viewport's scale, as Archi's cell editor takes it.
        fontFamily: `"${editorFont.family}", sans-serif`,
        fontSize,
        fontWeight: editorFont.bold ? 'bold' : 'normal',
        fontStyle: editorFont.italic ? 'italic' : 'normal',
        color: edit.fontColour ?? '#000000',
      }}
      onChange={(event) => {
        onChange(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          end(false);
        } else if (event.key === 'Enter' && (!edit.multiLine || event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          end(true);
        }
      }}
      onBlur={() => {
        end(true);
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
    />
  );
}
