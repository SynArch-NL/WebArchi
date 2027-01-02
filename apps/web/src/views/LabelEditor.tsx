// The cell editor over a label, as both shells edit a name or a note's text in place (Archi's
// LabelDirectEditManager and MultiLineTextDirectEditManager): a text area over the object's bounds
// at the viewport's scale, with the focus and the text selected; Enter commits a name, Ctrl+Enter a
// content, Escape cancels, a blur commits. In the touch shell, back cancels too (#220).
//
// A press anywhere outside it commits as well, with a finger, a pen, or a mouse, before the press does
// anything else (#663). The editor hears that press itself and waits for no blur: the diagram keeps the
// browser from moving the focus at a press on it, and browsers differ in what a finger's press on a
// control gives the focus to. The start of the press counts, so one that goes on to move or pinch the
// view commits too. The selection handles of a phone are the browser's own and no press on the page.
//
// An editor that goes otherwise follows the rule of the fields (`model/leaving.ts`, #571): one that
// another label takes the place of, or whose view the user leaves, commits, and one whose view goes by
// itself drops its text with a notice.

import type { Viewport } from '@webarchi/diagram';
import { toScreen } from '@webarchi/diagram';
import { nameText, type LabelEdit } from '@webarchi/editing';
import { fontPixels, parseFont } from '@webarchi/notation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Place, useTyping } from '../model/leaving.ts';
import styles from './LabelEditor.module.css';

interface LabelEditorProps {
  edit: LabelEdit;
  viewport: Viewport;
  /**
   * The smallest size of the editor's font, in pixels, which the touch shell asks for: a phone
   * zooms the page into a field with a smaller one. The figure's font at the scale without it.
   */
  minFontPixels?: number;
  /**
   * The editor ends, once: with the text to store, or with nothing when it is given up or unchanged; and
   * whether it has the focus until then, which falls to the page unless the shell gives it to the view.
   */
  onEnd: (text: string | undefined, hadFocus: boolean) => void;
}

/** The editor of a label, each label with one of its own: the label is a place of the user's choice. */
export function LabelEditor(props: LabelEditorProps) {
  const { id } = props.edit;
  return (
    <Place at={id}>
      <Editor key={id} {...props} />
    </Place>
  );
}

function Editor({ edit, viewport, minFontPixels, onEnd }: LabelEditorProps) {
  const { t } = useTranslation();
  const [value, setValue] = useState(edit.text);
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
    onEnd(
      commit && value !== edit.text ? value : undefined,
      field.current !== null && field.current === document.activeElement,
    );
  };
  const store = () => {
    end(true);
  };
  const giveUp = useTyping(true, {
    held: () =>
      ended.current || value === edit.text
        ? undefined
        : { field: t('views.labelEditor'), text: value },
    leave: store,
    giveUp: () => {
      end(false);
    },
    left: () => false,
    stands: () => true,
  });
  // Set anew at every render, with the text as it is by then.
  useLayoutEffect(() => {
    const pressed = (event: PointerEvent) => {
      if (event.target !== field.current) {
        store();
      }
    };
    document.addEventListener('pointerdown', pressed, true);
    return () => {
      document.removeEventListener('pointerdown', pressed, true);
    };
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
      value={value}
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
        // A name is one line, without what XML cannot hold.
        const text = event.currentTarget.value;
        setValue(edit.multiLine ? text : nameText(text));
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          giveUp();
        } else if (event.key === 'Enter' && (!edit.multiLine || event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          store();
        }
      }}
      onBlur={store}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
    />
  );
}
