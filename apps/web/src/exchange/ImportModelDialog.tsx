// Archi's "Import Model" into the open model, rebuilt after its wizard and its status log
// (com.archimatetool.modelimporter/…/ImportModelWizard.java, ImportModelPage.java,
// ImportModelHandler.java, StatusDialog.java, and StatusMessage.java; Archi's own code, MIT):
// - "Import from file": the .archimate file, from the browser's file chooser;
// - "Options": Update existing objects and folders; Update model information and top-level
//   folders, enabled only with the first; Show Status Dialog after importing; kept per browser,
//   as Archi keeps them in its preferences;
// - Import, refused without a file ("Provide a file name"); the import is one command, "Import
//   Model", for Undo and Redo, as Archi's compound command;
// - after the import, the Status Log: its lines with "[Info]" and "[Warn]", filtered by
//   Information and Warnings, "Nothing updated." without any, and Copy to Clipboard;
// - a result that Archi's model checker refuses shows "Error in model" with its problems, where
//   Archi shows it after applying the import; another refusal shows "Import Model" with its
//   reason.

import type { OperationResult } from '@webarchi/app-api-client';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { OperationFailure } from '../editing/operations.ts';
import { ModelErrorDialog } from './ImportReport.tsx';
import styles from './ExchangeDialogs.module.css';
import { base64OfFile, modelImportOptions, setModelImportOptions } from './importModel.ts';
import { StatusLogDialog } from './StatusLogDialog.tsx';

type Phase =
  | { readonly kind: 'choose' }
  | { readonly kind: 'importing' }
  | { readonly kind: 'log'; readonly lines: NonNullable<OperationResult['importLog']> }
  | { readonly kind: 'modelError'; readonly problems: OperationFailure['issues'] }
  | { readonly kind: 'failed'; readonly message: string };

export function ImportModelDialog({
  modelName,
  onClose,
}: {
  modelName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const editing = useEditingActions();
  const [options, setOptions] = useState(modelImportOptions);
  const [file, setFile] = useState<File | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>({ kind: 'choose' });

  if (phase.kind === 'log') {
    return <StatusLogDialog lines={phase.lines} onClose={onClose} />;
  }
  if (phase.kind === 'modelError') {
    return <ModelErrorDialog model={modelName} problems={phase.problems} onClose={onClose} />;
  }
  if (phase.kind === 'failed') {
    return (
      <ConfirmDialog
        title={t('exchange.importModel.title')}
        question={phase.message}
        confirmLabel={t('exchange.importModel.ok')}
        single
        onConfirm={onClose}
        onCancel={onClose}
      />
    );
  }

  const start = async (chosen: File) => {
    setModelImportOptions(options);
    setPhase({ kind: 'importing' });
    // It has its place before it reads its file, so that an Undo meanwhile is of the import (#567).
    const asked = editing.ask(undefined, { adds: true });
    let file: string;
    try {
      file = await base64OfFile(chosen);
    } catch (error: unknown) {
      asked.end();
      // A file that the browser can no longer read, such as one moved since it was chosen.
      setPhase({
        kind: 'failed',
        message: t('exchange.importModel.failed', {
          message: error instanceof Error ? error.message : String(error),
        }),
      });
      return;
    }
    let refusal: Phase | undefined;
    const result = await editing.run(
      t('exchange.importModel.label'),
      {
        type: 'importModel',
        file,
        update: options.update || options.updateAll,
        updateAll: options.updateAll,
      },
      undefined,
      (error) => {
        if (error instanceof OperationFailure && error.code === 'ModelCheckFailed') {
          refusal = { kind: 'modelError', problems: error.issues };
        } else {
          const detail =
            error instanceof OperationFailure && error.issues.length > 0
              ? error.issues.map((issue) => issue.message).join('\n')
              : error instanceof Error
                ? error.message
                : String(error);
          refusal = {
            kind: 'failed',
            message: t('exchange.importModel.failed', { message: detail }),
          };
        }
        return true;
      },
      undefined,
      undefined,
      asked,
    );
    if (refusal !== undefined) {
      setPhase(refusal);
    } else if (result !== undefined && options.showStatus) {
      setPhase({ kind: 'log', lines: result.importLog ?? [] });
    } else {
      onClose();
    }
  };

  const importing = phase.kind === 'importing';
  return (
    <ConfirmDialog
      title={t('exchange.importModel.title')}
      question={t('exchange.importModel.description')}
      confirmLabel={t('exchange.importModel.import')}
      cancelLabel={t('exchange.importModel.cancel')}
      confirmDisabled={file === undefined || importing}
      waits={importing}
      onConfirm={() => {
        if (file !== undefined) {
          void start(file);
        }
      }}
      onCancel={() => {
        if (!importing) {
          onClose();
        }
      }}
    >
      <fieldset className={styles.group}>
        <legend>{t('exchange.importModel.from')}</legend>
        <label className={styles.row}>
          <span>{t('exchange.importModel.file')}</span>
          <input
            type="file"
            accept=".archimate"
            onChange={(event) => {
              setFile(event.target.files?.[0]);
            }}
          />
        </label>
        {file === undefined ? (
          <p className={styles.problem}>{t('exchange.importModel.noFile')}</p>
        ) : null}
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t('exchange.importModel.options')}</legend>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.update}
            onChange={(event) => {
              const update = event.target.checked;
              setOptions({ ...options, update, updateAll: update && options.updateAll });
            }}
          />
          {t('exchange.importModel.update')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.updateAll}
            disabled={!options.update}
            onChange={(event) => {
              setOptions({ ...options, updateAll: event.target.checked });
            }}
          />
          {t('exchange.importModel.updateAll')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.showStatus}
            onChange={(event) => {
              setOptions({ ...options, showStatus: event.target.checked });
            }}
          />
          {t('exchange.importModel.showStatus')}
        </label>
      </fieldset>
      {importing ? (
        <p role="status" className={styles.status}>
          {t('exchange.importModel.importing')}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
