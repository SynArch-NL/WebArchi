// The fields of the details sheet in the touch shell (touch-shell-plan §2.6, #173), as the classic
// shell's properties panel edits them (`workbench/properties/sections.tsx`): a line of text that
// applies on Enter or when the field is left, a text of several lines that applies when it is left
// (with the Markdown preview of documentation), a choice, and a check box. A typed text applies at
// the version that the field showed when the typing started (`model/draft.ts`), so that a change by
// someone else read meanwhile conflicts rather than being overwritten. It also applies at a tap on
// another object, which takes the field away (`model/leaving.ts`, #571), and Escape gives the typing
// up, as back does. Their text is at least 16 pixels, so that a phone does not zoom into the field.
// All of them wait while the panel around them could not be read again (`KeptContent.tsx`, #596).

import { useQuery } from '@tanstack/react-query';
import { nameText, xmlText } from '@webarchi/editing';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../icons.tsx';
import { useKept } from '../KeptContent.tsx';
import { useDraft } from '../model/draft.ts';
import { markdownQuery, savedPreview, savePreview } from '../model/markdownPreview.ts';
import { PreviewCut } from '../model/PreviewCut.tsx';
import { useNumberField } from '../model/numberField.ts';
import { isField } from '../focusMoves.ts';
import { cls } from './classes.ts';

/** A part of a sheet under its heading. */
export function Section({
  heading,
  place,
  children,
}: {
  heading: string;
  /** The ref of the part, for what follows whether it is in sight (`inSight.ts`). */
  place?: Ref<HTMLElement>;
  children: ReactNode;
}) {
  return (
    <section ref={place} className={cls('section')}>
      <h3 className={cls('sectionHeading')}>{heading}</h3>
      {children}
    </section>
  );
}

/** A label above its field. */
export function Field({
  label,
  htmlFor,
  aside,
  children,
}: {
  label: string;
  /** The ID of the field, which the label names; none for a group of controls. */
  htmlFor?: string | undefined;
  /** What stands right of the label, such as the switch to the Markdown preview. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={cls('field')}>
      <div className={cls('fieldHead')}>
        {htmlFor === undefined ? (
          <span className={cls('fieldLabel')}>{label}</span>
        ) : (
          <label className={cls('fieldLabel')} htmlFor={htmlFor}>
            {label}
          </label>
        )}
        {aside}
      </div>
      {children}
    </div>
  );
}

/**
 * The keys of a field in which something is typed: Enter applies it, for a text of several lines
 * (`lines`) with Ctrl or Cmd, and Escape gives the typing up. The Escape goes on, so that it also closes
 * a sheet over the page.
 */
export function onFieldKey(
  event: ReactKeyboardEvent,
  { apply, giveUp, lines = false }: { apply: () => void; giveUp: () => void; lines?: boolean },
): void {
  if (event.key === 'Enter' && (!lines || event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    apply();
  } else if (event.key === 'Escape') {
    giveUp();
  }
}

/** A line of text, such as a name: Enter or leaving the field applies it when it changed. */
export function TextInput<Version>({
  label,
  value,
  version,
  readOnly = false,
  placeholder,
  selected = false,
  onCommit,
}: {
  label: string;
  value: string;
  /** The version of what the field shows, as read. */
  version: Version;
  readOnly?: boolean;
  placeholder?: string;
  /** Whether the field takes the focus with its text chosen when it shows, to type over it. */
  selected?: boolean;
  onCommit: (text: string, version: Version) => void;
}) {
  const id = useId();
  const kept = useKept();
  const { draft, change, commit, leave, giveUp } = useDraft(label, value, version, onCommit);
  const input = useRef<HTMLInputElement>(null);
  // A field `selected` takes the focus with its text chosen when it shows. The dialog around it
  // (React Aria's) may take the focus for itself as it opens; the field then takes it back, once,
  // and not after the user's first press or key, which may focus the dialog on purpose.
  useEffect(() => {
    const field = input.current;
    if (!selected || field === null) {
      return;
    }
    // It shows after reads, such as those of a new model: a field elsewhere that took the focus
    // meanwhile keeps it (#262).
    const holder = field.closest('[role="dialog"], aside');
    const now = document.activeElement;
    if (
      now instanceof Element &&
      now !== field &&
      isField(now) &&
      !(holder?.contains(now) ?? false)
    ) {
      return;
    }
    field.focus();
    field.select();
    const dialog = field.closest('[role="dialog"]');
    const stop = () => {
      dialog?.removeEventListener('focusin', back);
      document.removeEventListener('pointerdown', stop, true);
      document.removeEventListener('keydown', stop, true);
    };
    const back = (event: Event) => {
      if (event.target === dialog) {
        stop();
        field.focus();
        field.select();
      }
    };
    dialog?.addEventListener('focusin', back);
    document.addEventListener('pointerdown', stop, true);
    document.addEventListener('keydown', stop, true);
    return stop;
    // When the field shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Field label={label} htmlFor={id}>
      <input
        ref={input}
        id={id}
        className={cls('input')}
        value={draft}
        readOnly={readOnly || kept}
        placeholder={placeholder}
        enterKeyHint="done"
        onChange={(event) => {
          change(nameText(event.currentTarget.value));
        }}
        onKeyDown={(event) => {
          onFieldKey(event, { apply: commit, giveUp });
        }}
        onBlur={leave}
      />
    </Field>
  );
}

/**
 * A text of several lines, such as documentation: Enter is a new line, and leaving the field or
 * Ctrl+Enter (Cmd+Enter) applies it when it changed. With `markdown`, a switch shows the text's
 * Markdown preview, which the browser remembers for both shells.
 */
export function TextArea<Version>({
  label,
  value,
  version,
  readOnly = false,
  markdown = false,
  placeholder,
  onCommit,
}: {
  label: string;
  value: string;
  version: Version;
  readOnly?: boolean;
  markdown?: boolean;
  placeholder?: string;
  onCommit: (text: string, version: Version) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const kept = useKept();
  const [preview, setPreview] = useState(() => markdown && savedPreview());
  const { draft, change, commit, leave, giveUp } = useDraft(label, value, version, onCommit);
  const html = useQuery(markdownQuery(draft, preview));
  return (
    <Field
      label={label}
      htmlFor={preview ? undefined : id}
      aside={
        markdown ? (
          <button
            type="button"
            className={cls('fieldSwitch')}
            aria-controls={id}
            aria-pressed={preview}
            onClick={() => {
              setPreview(!preview);
              savePreview(!preview);
            }}
          >
            {preview ? t('properties.text') : t('properties.preview')}
          </button>
        ) : null
      }
    >
      {preview ? (
        <div id={id} className={cls('markdown')} aria-label={label}>
          {/* Rendered by markdown-it and sanitised by DOMPurify (markdown.ts). */}
          <div dangerouslySetInnerHTML={{ __html: html.data ?? '' }} />
          <PreviewCut text={draft} />
        </div>
      ) : (
        <textarea
          id={id}
          className={cls('input', 'textArea')}
          value={draft}
          readOnly={readOnly || kept}
          placeholder={placeholder}
          rows={4}
          onChange={(event) => {
            change(xmlText(event.currentTarget.value));
          }}
          onKeyDown={(event) => {
            onFieldKey(event, { apply: commit, giveUp, lines: true });
          }}
          onBlur={leave}
        />
      )}
    </Field>
  );
}

/**
 * A whole number within limits, such as a legend's rows per column: Enter or leaving the field
 * applies it when it changed, kept within the limits; a text that is no whole number shows the value
 * again (`model/numberField.ts`, both shells' rules).
 */
export function NumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  readOnly = false,
  onStart,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  /** The step of the field's arrows, such as 5 for an opacity; any whole number may be typed. */
  step?: number;
  readOnly?: boolean;
  /** Tells that a typing began, so that an edit can take the versions shown then. */
  onStart?: () => void;
  onCommit: (value: number) => void;
}) {
  const id = useId();
  const { text, change, commit, leave, giveUp } = useNumberField(label, value, {
    min,
    max,
    onStart,
    onValue: onCommit,
  });
  return (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        className={cls('input')}
        type="number"
        // A keypad of digits alone has no minus, which a number below zero needs.
        inputMode={min < 0 ? 'text' : 'numeric'}
        min={min}
        max={max}
        step={step}
        value={text}
        readOnly={readOnly}
        enterKeyHint="done"
        onChange={(event) => {
          change(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          const { value: entered } = event.currentTarget;
          onFieldKey(event, {
            apply: () => {
              commit(entered);
            },
            giveUp,
          });
        }}
        onBlur={(event) => {
          leave(event.currentTarget.value);
        }}
      />
    </Field>
  );
}

/** A choice, such as an access type or a specialization. */
export function Choice({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { readonly value: string; readonly label: string }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <select
        id={id}
        className={cls('input')}
        value={value}
        disabled={useKept() || disabled}
        onChange={(event) => {
          onChange(event.currentTarget.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A check box with its text, and an icon before it, as a row for a finger. */
export function Check({
  label,
  icon,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  icon?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={cls('row', 'checkRow')}>
      <input
        type="checkbox"
        checked={checked}
        disabled={useKept() || disabled}
        onChange={(event) => {
          onChange(event.currentTarget.checked);
        }}
      />
      {icon === undefined ? null : <ClassIcon type={icon} className={cls('listIcon')} />}
      <span className={cls('rowText')}>{label}</span>
    </label>
  );
}
