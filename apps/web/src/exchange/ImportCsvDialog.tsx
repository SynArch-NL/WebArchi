// Archi's "Import ▸ CSV Data Into Selected Model" (com.archimatetool.csv/…/importer/
// CSVImportHandler.java and CSVImporter.java; Archi's own code, MIT). Archi asks for one file and
// takes the other two beside it by their names; a browser gives no folder, so the dialog takes
// one to three files, each known by Archi's rule of its name, and refuses a file that is none of
// them ("File should contain element, relations, or properties information"). The import is one
// command, "Import Model", for Undo and Redo, as Archi's model importer makes it; a file that
// Archi refuses shows "Import CSV" with Archi's message.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { OperationFailure } from '../editing/operations.ts';
import { csvFileKind } from './csv.ts';
import styles from './ExchangeDialogs.module.css';

export function ImportCsvDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const editing = useEditingActions();
  const [files, setFiles] = useState<readonly File[]>([]);
  const [importing, setImporting] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);

  const unknown = files.find((file) => csvFileKind(file.name) === undefined);
  const twice = (['elements', 'relations', 'properties'] as const).find(
    (kind) => files.filter((file) => csvFileKind(file.name) === kind).length > 1,
  );

  if (failure !== undefined) {
    return (
      <ConfirmDialog
        title={t('exchange.csvImport.title')}
        question={failure}
        confirmLabel={t('exchange.csvImport.ok')}
        single
        onConfirm={onClose}
        onCancel={onClose}
      />
    );
  }

  const start = async () => {
    setImporting(true);
    // It has its place before it reads its files, so that an Undo meanwhile is of the import (#567).
    const asked = editing.ask(undefined, { adds: true });
    const texts: Record<string, string> = {};
    try {
      for (const file of files) {
        const kind = csvFileKind(file.name);
        if (kind !== undefined) {
          texts[kind] = await file.text();
        }
      }
    } catch (error: unknown) {
      asked.end();
      // A file that the browser can no longer read, such as one moved since it was chosen.
      setFailure(error instanceof Error ? error.message : String(error));
      return;
    }
    let refused: string | undefined;
    await editing.run(
      t('exchange.importModel.label'),
      { type: 'importCsv', ...texts },
      undefined,
      (error) => {
        refused =
          error instanceof OperationFailure || error instanceof Error
            ? error.message
            : String(error);
        return true;
      },
      undefined,
      undefined,
      asked,
    );
    if (refused !== undefined) {
      setFailure(refused);
    } else {
      // Made, or not for a user who may only read by now, which `run` tells itself (#678).
      onClose();
    }
  };

  return (
    <ConfirmDialog
      title={t('exchange.csvImport.title')}
      question={t('exchange.csvImport.description')}
      confirmLabel={t('exchange.csvImport.import')}
      cancelLabel={t('exchange.csvImport.cancel')}
      confirmDisabled={
        files.length === 0 || unknown !== undefined || twice !== undefined || importing
      }
      waits={importing}
      onConfirm={() => {
        void start();
      }}
      onCancel={() => {
        if (!importing) {
          onClose();
        }
      }}
    >
      <label className={styles.row}>
        <span>{t('exchange.csvImport.files')}</span>
        <input
          type="file"
          multiple
          accept=".csv,.txt"
          onChange={(event) => {
            setFiles([...(event.target.files ?? [])]);
          }}
        />
      </label>
      {unknown === undefined ? null : (
        <p className={styles.problem}>{t('exchange.csvImport.unknownFile')}</p>
      )}
      {twice === undefined ? null : (
        <p className={styles.problem}>{t('exchange.csvImport.twice', { kind: twice })}</p>
      )}
      {files.length > 0 && unknown === undefined ? (
        <ul className={styles.names}>
          {files.map((file) => (
            <li key={file.name}>{file.name}</li>
          ))}
        </ul>
      ) : null}
      {importing ? (
        <p role="status" className={styles.status}>
          {t('exchange.csvImport.importing')}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
