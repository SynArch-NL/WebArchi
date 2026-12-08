// What an import found, as Archi reports it (rebuilt after showErrorDialog of
// com.archimatetool.editor/src/com/archimatetool/editor/model/ModelChecker.java; Archi's own code,
// MIT): a model that Archi's model checker refuses is "Error in model", with the model's name and
// the problems sorted, and last the line that says how many more the app-api did not list, which
// Archi has not (issue #358); an accepted model with warnings of its file shows them once, before
// it opens, where Archi shows them when it opens a model. Both shells show them (`ImportReports`).

import type { ImportResponse } from '@webarchi/app-api-client';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import type { FileImport } from './fileImport.ts';
import styles from './ExchangeDialogs.module.css';

/** Archi sorts the messages with Java's String order, which compares UTF-16 code units. */
export function sortedMessages(messages: readonly string[]): string[] {
  return [...messages].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** A problem as the app-api answers it. */
interface Problem {
  readonly code: string;
  readonly message: string;
}

/** The code of the entry with which the app-api ends a list of problems that it cuts. */
const NOT_LISTED = 'IssuesNotListed';

/**
 * The lines of "Error in model": the problems sorted as Archi sorts them, and after them the entry
 * that says how many more the app-api did not list, which would sort among them by its number.
 */
function reportedMessages(problems: readonly Problem[]): string[] {
  const messagesOf = (listed: boolean) =>
    problems
      .filter((problem) => (problem.code === NOT_LISTED) !== listed)
      .map((problem) => problem.message);
  return [...sortedMessages(messagesOf(true)), ...messagesOf(false)];
}

export function ModelErrorDialog({
  model,
  problems,
  onClose,
}: {
  model: string;
  problems: readonly Problem[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      title={t('library.modelError.title')}
      question={t('library.modelError.message', { name: model })}
      confirmLabel={t('library.modelError.ok')}
      single
      onConfirm={onClose}
      onCancel={onClose}
    >
      <ul className={styles.report}>
        {reportedMessages(problems).map((message, index) => (
          <li key={index}>{message}</li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}

export function ImportWarningsDialog({
  fileName,
  warnings,
  onOpen,
}: {
  fileName: string;
  warnings: ImportResponse['warnings'];
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      title={t('library.importWarnings.title')}
      question={t('library.importWarnings.message', { fileName })}
      confirmLabel={t('library.importWarnings.open')}
      single
      onConfirm={onOpen}
      onCancel={onOpen}
    >
      <ul className={styles.report}>
        {warnings.map((warning, index) => (
          <li key={index}>{warning.message}</li>
        ))}
      </ul>
    </ConfirmDialog>
  );
}

/** What an import of a model file found, as the import in `fileImport.ts` reports it. */
export function ImportReports({ state }: { state: FileImport }) {
  return (
    <>
      {state.refusalShown === undefined ? null : (
        <ModelErrorDialog
          model={state.refusalShown.model ?? state.fileName}
          problems={state.refusalShown.issues ?? []}
          onClose={state.closeRefusal}
        />
      )}
      {state.warned === undefined ? null : (
        <ImportWarningsDialog
          fileName={state.warned.fileName}
          warnings={state.warned.result.warnings}
          onOpen={state.openWarned}
        />
      )}
    </>
  );
}
