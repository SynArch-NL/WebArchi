// The sections of the properties panel, rebuilt after Archi's property sections
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/), read-only:
// a labelled field (`createNameControl` and friends), the documentation with its Markdown preview
// (MarkdownControl), the user properties (UserPropertiesSection), "Model Relations"
// (UsedInRelationshipsSection), and "Used in Views" (UsedInViewsSection).

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConceptViewsResponse, RelationsResponse } from '@webarchi/app-api-client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { treePathQuery, uncancelled } from '../../api/queries.ts';
import { useEditing } from '../../editing/EditingContext.tsx';
import { nameText, xmlText } from '../../editing/text.ts';
import { ClassIcon } from '../../icons.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './PropertiesPanel.module.css';

/** A label with its value, as Archi's sections lay them out. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <span className={styles.label}>{label}</span>
      <div className={styles.value}>{children}</div>
    </div>
  );
}

/**
 * An editable single-line field, as Archi's PropertySectionTextControl: Enter or leaving the field
 * applies the text when it differs from the stored value; line breaks and characters that XML
 * cannot hold are left out. A new stored value replaces the text unless it is being typed; so does
 * a reading again after an edit that was not made. The text applies at the version that the field
 * showed when the typing started, so that a change by someone else read meanwhile conflicts rather
 * than being overwritten.
 */
export function TextField({
  label,
  value,
  version,
  readOnly = false,
  onCommit,
}: {
  label: string;
  value: string;
  /** The version of the object whose value the field shows. */
  version: string;
  readOnly?: boolean;
  onCommit: (value: string, version: string) => void;
}) {
  const { revision } = useEditing();
  const [text, setText] = useState(value);
  const typing = useRef(false);
  const typedAt = useRef(version);
  useEffect(() => {
    if (!typing.current) {
      setText(value);
    }
  }, [value, revision]);
  const commit = () => {
    typing.current = false;
    if (text !== value) {
      onCommit(text, typedAt.current);
    }
  };
  return (
    <Field label={label}>
      <input
        className={styles.input}
        value={text}
        readOnly={readOnly}
        aria-label={label}
        onChange={(event) => {
          if (!typing.current) {
            typedAt.current = version;
          }
          typing.current = true;
          setText(nameText(event.currentTarget.value));
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
        onBlur={() => {
          if (typing.current) {
            commit();
          }
        }}
      />
    </Field>
  );
}

/** A choice of Archi's combo fields (access type, junction type, viewpoint, specialization). */
export function SelectField({
  label,
  value,
  options,
  onChange,
  button,
}: {
  label: string;
  value: string;
  options: readonly { readonly value: string; readonly label: string }[];
  onChange: (value: string) => void;
  /** A button beside the field, such as the specialization's " ... ". */
  button?: { readonly text: string; readonly title: string; readonly onClick: () => void };
}) {
  const select = (
    <select
      className={styles.input}
      value={value}
      aria-label={label}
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
  );
  return (
    <Field label={label}>
      {button === undefined ? (
        select
      ) : (
        <span className={styles.withButton}>
          {select}
          <button
            type="button"
            className={styles.fieldButton}
            title={button.title}
            aria-label={button.title}
            onClick={button.onClick}
          >
            {button.text}
          </button>
        </span>
      )}
    </Field>
  );
}

/** A check box of a section, as Archi's Directed. */
export function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={(event) => {
          onChange(event.currentTarget.checked);
        }}
      />
    </Field>
  );
}

/** A read-only text field: selectable and focusable, as Archi's locked text controls. */
export function TextValue({ label, value }: { label: string; value: string }) {
  return (
    <Field label={label}>
      <input className={styles.input} readOnly value={value} aria-label={label} />
    </Field>
  );
}

const MARKDOWN_KEY = 'webarchi.properties.markdown';

function savedPreview(): boolean {
  try {
    return window.localStorage.getItem(MARKDOWN_KEY) === 'preview';
  } catch {
    return false;
  }
}

/**
 * Documentation or purpose: the text, or its Markdown preview. Archi starts with the text
 * (`MARKDOWN_MODE` 0) and keeps the choice for every documentation control; so does this, per
 * browser.
 */
export function Documentation({
  label,
  text,
  version = '',
  onCommit,
}: {
  label: string;
  text: string;
  /** The version of the object whose text the field shows, for an editable field. */
  version?: string;
  /**
   * Applies an edited text, as Archi's StyledTextControl: on Ctrl+Enter (Cmd+Enter) or when the
   * field loses the focus, when the text changed; Enter is a new line. Without it, read-only. The
   * text applies at the version that the field showed when the typing started, as in TextField.
   */
  onCommit?: (text: string, version: string) => void;
}) {
  const { t } = useTranslation();
  const { revision } = useEditing();
  const [preview, setPreview] = useState(savedPreview);
  const [draft, setDraft] = useState(text);
  const typing = useRef(false);
  const typedAt = useRef(version);
  useEffect(() => {
    if (!typing.current) {
      setDraft(text);
    }
  }, [text, revision]);
  const commit = () => {
    typing.current = false;
    if (draft !== text) {
      onCommit?.(draft, typedAt.current);
    }
  };
  // markdown-it and DOMPurify load only when a preview is asked for.
  const html = useQuery({
    queryKey: ['markdown', draft],
    queryFn: async () => (await import('../../markdown.ts')).renderMarkdown(draft),
    enabled: preview,
    staleTime: Infinity,
  });
  const id = useId();
  const toggle = () => {
    const next = !preview;
    setPreview(next);
    try {
      window.localStorage.setItem(MARKDOWN_KEY, next ? 'preview' : 'text');
    } catch {
      // Without storage the choice holds for this panel only.
    }
  };
  return (
    <Field label={label}>
      <div className={styles.documentation}>
        {preview ? (
          <div
            id={id}
            className={styles.markdown}
            aria-label={label}
            // Rendered by markdown-it and sanitised by DOMPurify (markdown.ts).
            dangerouslySetInnerHTML={{ __html: html.data ?? '' }}
          />
        ) : (
          <textarea
            id={id}
            className={styles.text}
            readOnly={onCommit === undefined}
            value={draft}
            aria-label={label}
            onChange={(event) => {
              if (!typing.current) {
                typedAt.current = version;
              }
              typing.current = true;
              setDraft(xmlText(event.currentTarget.value));
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                commit();
              }
            }}
            onBlur={() => {
              if (typing.current) {
                commit();
              }
            }}
          />
        )}
        <button
          type="button"
          className={styles.mode}
          aria-controls={id}
          aria-pressed={preview}
          title={preview ? t('properties.showText') : t('properties.showPreview')}
          onClick={toggle}
        >
          {preview ? t('properties.text') : t('properties.preview')}
        </button>
      </div>
    </Field>
  );
}

/** The user properties: a table of names and values. */
export function PropertiesTable({
  properties,
}: {
  properties: readonly { key: string; value: string }[];
}) {
  const { t } = useTranslation();
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">{t('properties.name')}</th>
          <th scope="col">{t('properties.value')}</th>
        </tr>
      </thead>
      <tbody>
        {properties.length === 0 ? (
          <tr>
            <td colSpan={2} className={styles.muted}>
              {t('properties.noProperties')}
            </td>
          </tr>
        ) : (
          properties.map((property, index) => (
            // Keys may repeat, as in Archi; the position tells them apart.
            <tr key={index}>
              <td>{property.key}</td>
              <td>{property.value}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/**
 * Shows objects in the model tree: their folders open, they are selected, and the first is scrolled
 * to. An object whose place cannot be read, such as one deleted meanwhile, is left out; when none
 * can be read, the first failure is the answer.
 */
export function useRevealInTree(): (ids: string | readonly string[]) => Promise<void> {
  const { modelId, reveal } = useWorkbench();
  const client = useQueryClient();
  return async (ids) => {
    const all = typeof ids === 'string' ? [ids] : ids;
    const reads = await Promise.allSettled(
      all.map((id) => uncancelled(() => client.query(treePathQuery(modelId, id)))),
    );
    const found = all.flatMap((id, index) => {
      const read = reads[index];
      return read?.status === 'fulfilled' ? [{ id, path: read.value.path }] : [];
    });
    const [first, ...others] = found;
    if (first !== undefined) {
      reveal(first.id, first.path, others);
      return;
    }
    const failed = reads.find((read) => read.status === 'rejected');
    if (failed !== undefined) {
      throw failed.reason;
    }
  };
}

interface AnalysisItem {
  readonly id: string;
  readonly type: string;
  readonly text: string;
  readonly unused?: boolean;
}

/**
 * A list of the analysis tab. As Archi's tables: a double click (or Enter) acts on an item; here
 * it shows the item in the model tree.
 */
function AnalysisList({
  label,
  items,
  icon,
  hint,
  onOpen,
}: {
  label: string;
  items: readonly AnalysisItem[];
  icon?: string;
  /** The tooltip of an item: what a double click does. */
  hint?: string;
  /** What a double click does; without it, the item shows in the model tree. */
  onOpen?: (item: AnalysisItem) => void;
}) {
  const { t } = useTranslation();
  const revealInTree = useRevealInTree();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const open = (item: AnalysisItem) => {
    setFailed(undefined);
    if (onOpen !== undefined) {
      onOpen(item);
      return;
    }
    revealInTree(item.id).catch((error: unknown) => {
      setFailed(error instanceof Error ? error.message : String(error));
    });
  };
  return (
    <Field label={label}>
      <ul className={styles.list} aria-label={label}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={styles.item}
              aria-current={chosen === item.id || undefined}
              title={hint ?? t('properties.showInTree')}
              onClick={() => {
                setChosen(item.id);
              }}
              onDoubleClick={() => {
                open(item);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  open(item);
                }
              }}
            >
              <ClassIcon type={icon ?? item.type} />
              <span className={item.unused === true ? styles.unused : undefined}>{item.text}</span>
            </button>
          </li>
        ))}
      </ul>
      {failed === undefined ? null : (
        <p role="alert" className={styles.error}>
          {failed}
        </p>
      )}
    </Field>
  );
}

/** "Model Relations": the relationships of the concept, unused ones in italics. */
export function ModelRelations({ relations }: { relations: RelationsResponse }) {
  const { t } = useTranslation();
  return (
    <AnalysisList
      label={t('properties.modelRelations')}
      items={relations.items.map(({ relationship }) => ({
        id: relationship.id,
        type: relationship.type,
        text: relationship.text,
        unused: !relationship.usedInViews,
      }))}
    />
  );
}

/**
 * "Used in Views": the views that show the concept, all with Archi's view icon. A double click
 * opens the view with the concept selected in it.
 */
export function UsedInViews({
  views,
  conceptId,
}: {
  views: ConceptViewsResponse;
  conceptId: string;
}) {
  const { t } = useTranslation();
  const { openView } = useWorkbench();
  return (
    <AnalysisList
      label={t('properties.usedInViews')}
      icon="ArchimateDiagramModel"
      hint={t('properties.openView')}
      items={views.items.map((view) => ({ id: view.id, type: view.type, text: view.label }))}
      onOpen={(item) => {
        openView({ id: item.id, label: item.text, select: conceptId });
      }}
    />
  );
}
