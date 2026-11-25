// What an import found, as Archi reports it (rebuilt after showErrorDialog of
// com.archimatetool.editor/src/com/archimatetool/editor/model/ModelChecker.java; Archi's own code,
// MIT): a model that Archi's model checker refuses is "Error in model", with the model's name and
// the problems sorted; an accepted model with warnings of its file shows them once, before it opens,
// where Archi shows them when it opens a model. Both shells show them (`ImportReports`).

import type { ImportResponse } from '@webarchi/app-api-client';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import type { FileImport } from './fileImport.ts';
import styles from './ExchangeDialogs.module.css';

/** Archi sorts the messages with Java's String order, which compares UTF-16 code units. */
export function sortedMessages(messages: readonly string[]): string[] {
  return [...messages].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function ModelErrorDialog({
  model,
  messages,
  onClose,
}: {
  model: string;
  messages: readonly string[];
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
        {sortedMessages(messages).map((message, index) => (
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
          messages={(state.refusalShown.issues ?? []).map((issue) => issue.message)}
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
