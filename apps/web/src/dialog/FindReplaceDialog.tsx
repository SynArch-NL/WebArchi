// Archi's Find/Replace dialog (ui/findreplace/FindReplaceDialog): modeless, with Find and Replace
// With and their histories for the session, the direction, Case Sensitive, Whole Word, Include
// Folders (the model tree only), and Include Relations, and the buttons Find (the default), Find
// All, Replace, Replace All, and Close. It shows "Not Found" when an action finds nothing. The
// options are remembered for the browser, as Archi keeps its parameter bits in its dialog
// settings; the histories hold for the session, newest first, as Archi's do: for the page, and no
// longer than the user's session, as the texts are a model's (#301, browserStorage.ts).

import { canFind, canReplace } from '@webarchi/core';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { forgetAtSessionEnd, readStoredJson, writeStoredJson } from '../browserStorage.ts';
import {
  closeFindReplace,
  findProviderOf,
  useFindReplaceState,
  type FindParameters,
} from '../model/findReplace.ts';
import { useBackLayer } from '../shells/backLayers.tsx';
import { focusIsFree, focusNow } from '../focusMoves.ts';
import styles from './FindReplaceDialog.module.css';

type Options = Omit<FindParameters, 'text' | 'replace'>;

const DEFAULT_OPTIONS: Options = {
  forward: true,
  caseSensitive: false,
  wholeWord: false,
  includeFolders: false,
  includeRelations: false,
};

function storedOptions(): Options {
  const stored = readStoredJson('findReplace');
  return typeof stored === 'object' && stored !== null
    ? { ...DEFAULT_OPTIONS, ...stored }
    : DEFAULT_OPTIONS;
}

/** The histories of the session, newest first, without empty texts (Archi keeps them so). */
const findHistory: string[] = [];
const replaceHistory: string[] = [];
function remember(history: string[], text: string) {
  if (text === '') {
    return;
  }
  const at = history.indexOf(text);
  if (at >= 0) {
    history.splice(at, 1);
  }
  history.unshift(text);
}
forgetAtSessionEnd(() => {
  findHistory.length = 0;
  replaceHistory.length = 0;
});

/** The dialog of the part that opened it last; `canEdit`: whether the user may replace. */
export function FindReplaceDialog({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const { open, owner } = useFindReplaceState();
  // In the touch shell, back closes it as Escape does (#220).
  useBackLayer(open, closeFindReplace);
  const [text, setText] = useState(findHistory[0] ?? '');
  const [replace, setReplace] = useState(replaceHistory[0] ?? '');
  const [options, setOptions] = useState(storedOptions);
  const [notFound, setNotFound] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const findField = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const findList = useId();
  const replaceList = useId();

  useEffect(() => {
    if (open) {
      findField.current?.focus();
      findField.current?.select();
    }
  }, [open, owner]);
  useEffect(() => {
    // Without storage the options hold for this page only.
    writeStoredJson('findReplace', options);
  }, [options]);

  if (!open) {
    return null;
  }
  const provider = findProviderOf(owner);
  const tree = provider?.scope === 'tree';
  const findable = provider !== undefined && canFind(text) && !busy;
  // A reader finds, and replaces nothing (ADR-0016).
  const replaceable = findable && canReplace(text, replace) && canEdit;

  const run = async (action: 'find' | 'findAll' | 'replace' | 'replaceAll') => {
    if (provider === undefined) {
      return;
    }
    remember(findHistory, text);
    remember(replaceHistory, replace);
    // The find field takes the focus once the find or replacement is done, which a write may hold
    // for seconds: unless the user moved it on meanwhile (#262).
    const from = focusNow();
    setBusy(true);
    setFailure(undefined);
    setNote(undefined);
    try {
      const outcome = await provider[action]({
        text,
        replace,
        ...options,
        includeFolders: tree && options.includeFolders,
      });
      if (typeof outcome === 'boolean') {
        setNotFound(!outcome);
      } else {
        setNotFound(false);
        setNote(outcome.note);
      }
    } catch (error: unknown) {
      // A failed read; a failed edit shows in the notices of the workbench as well.
      setNotFound(false);
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
      if (focusIsFree(from)) {
        findField.current?.focus();
      }
    }
  };
  const option = (name: keyof Options, label: string, disabled = false) => (
    <label className={styles.option}>
      <input
        type="checkbox"
        checked={!disabled && options[name]}
        disabled={disabled || provider === undefined}
        onChange={(event) => {
          setOptions((current) => ({ ...current, [name]: event.target.checked }));
        }}
      />
      {label}
    </label>
  );

  return (
    <div
      className={styles.dialog}
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        // The keys of the dialog stay in it, away from the workbench's Undo and Redo.
        event.stopPropagation();
        if (event.key === 'Escape') {
          closeFindReplace();
        }
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {t('findReplace.title')}
      </h2>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (findable) {
            void run('find');
          }
        }}
      >
        <label className={styles.row}>
          {t('findReplace.find')}
          <input
            ref={findField}
            value={text}
            list={findList}
            onFocus={(event) => {
              event.target.select();
            }}
            onChange={(event) => {
              setText(event.target.value.replace(/[\r\n]/g, ''));
              setNotFound(false);
              setNote(undefined);
            }}
          />
        </label>
        <datalist id={findList}>
          {findHistory.map((each) => (
            <option key={each} value={each} />
          ))}
        </datalist>
        <label className={styles.row}>
          {t('findReplace.replaceWith')}
          <input
            value={replace}
            list={replaceList}
            onFocus={(event) => {
              event.target.select();
            }}
            onChange={(event) => {
              setReplace(event.target.value.replace(/[\r\n]/g, ''));
              setNotFound(false);
              setNote(undefined);
            }}
          />
        </label>
        <datalist id={replaceList}>
          {replaceHistory.map((each) => (
            <option key={each} value={each} />
          ))}
        </datalist>
        <div className={styles.groups}>
          <fieldset className={styles.group}>
            <legend>{t('findReplace.direction')}</legend>
            {(['forward', 'backward'] as const).map((direction) => (
              <label key={direction} className={styles.option}>
                <input
                  type="radio"
                  name={`${titleId}-direction`}
                  checked={options.forward === (direction === 'forward')}
                  disabled={provider === undefined}
                  onChange={() => {
                    setOptions((current) => ({ ...current, forward: direction === 'forward' }));
                  }}
                />
                {t(`findReplace.${direction}`)}
              </label>
            ))}
          </fieldset>
          <fieldset className={styles.group}>
            <legend>{t('findReplace.options')}</legend>
            {option('caseSensitive', t('findReplace.caseSensitive'))}
            {option('wholeWord', t('findReplace.wholeWord'))}
            {option('includeFolders', t('findReplace.includeFolders'), !tree)}
            {option('includeRelations', t('findReplace.includeRelations'))}
          </fieldset>
        </div>
        <p className={styles.status} role="status">
          {failure !== undefined
            ? t('findReplace.failed', { message: failure })
            : notFound
              ? t('findReplace.notFound')
              : (note ?? '')}
        </p>
        <div className={styles.buttons}>
          <button type="submit" className={styles.button} disabled={!findable}>
            {t('findReplace.findButton')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={!findable}
            onClick={() => void run('findAll')}
          >
            {t('findReplace.findAll')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={!replaceable}
            onClick={() => void run('replace')}
          >
            {t('findReplace.replace')}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={!replaceable}
            onClick={() => void run('replaceAll')}
          >
            {t('findReplace.replaceAll')}
          </button>
          <button type="button" className={styles.button} onClick={closeFindReplace}>
            {t('findReplace.close')}
          </button>
        </div>
      </form>
    </div>
  );
}
