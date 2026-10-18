// Archi's "Export Model to CSV files", rebuilt as one dialog after its wizard
// (com.archimatetool.csv/…/export/ExportAsCSVWizard.java, ExportAsCSVPage.java, and
// CSVExportHandler.java; Archi's own code, MIT): "Export" with the delimiter, the file prefix, and
// the encoding; "Options" with Strip newline characters and Excel compatible; "Output Files" with
// the three names; Save, which Archi names the Finish button. Archi's Output Folder is the
// browser's download, which saves the three files in one zip. The options are kept for the next
// export, as Archi keeps them on Finish; a failure shows "Export to CSV" / "Error exporting:".

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import {
  CSV_DELIMITERS,
  CSV_ENCODINGS,
  csvExportOptions,
  csvFileNames,
  exportCsvFiles,
  setCsvExportOptions,
  type CsvDelimiterName,
  type CsvEncodingName,
  type CsvExportOptions,
} from './csv.ts';
import styles from './ExchangeDialogs.module.css';

export function ExportCsvDialog({
  modelId,
  modelName,
  onClose,
}: {
  modelId: string;
  modelName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<CsvExportOptions>(csvExportOptions);
  const [exporting, setExporting] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);

  if (failure !== undefined) {
    return (
      <ConfirmDialog
        title={t('exchange.csvExport.errorTitle')}
        question={t('exchange.csvExport.failed', { message: failure })}
        confirmLabel={t('exchange.csvExport.ok')}
        single
        onConfirm={onClose}
        onCancel={onClose}
      />
    );
  }

  return (
    <ConfirmDialog
      title={t('exchange.csvExport.title')}
      question={t('exchange.csvExport.description')}
      confirmLabel={t('exchange.csvExport.save')}
      cancelLabel={t('exchange.csvExport.cancel')}
      confirmDisabled={exporting}
      onConfirm={() => {
        setCsvExportOptions(options);
        setExporting(true);
        exportCsvFiles(modelId, modelName, options).then(onClose, (error: unknown) => {
          setExporting(false);
          setFailure(error instanceof Error ? error.message : String(error));
        });
      }}
      // The export runs to its end once started, as an import does: Cancel waits for it.
      onCancel={() => {
        if (!exporting) {
          onClose();
        }
      }}
    >
      <fieldset className={styles.group}>
        <legend>{t('exchange.csvExport.export')}</legend>
        <label className={styles.row}>
          <span>{t('exchange.csvExport.delimiter')}</span>
          <select
            value={options.delimiter}
            onChange={(event) => {
              setOptions({ ...options, delimiter: event.target.value as CsvDelimiterName });
            }}
          >
            {CSV_DELIMITERS.map((delimiter) => (
              <option key={delimiter} value={delimiter}>
                {t(`exchange.csvExport.delimiters.${delimiter}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.row}>
          <span>{t('exchange.csvExport.prefix')}</span>
          <input
            type="text"
            value={options.prefix}
            onChange={(event) => {
              setOptions({ ...options, prefix: event.target.value });
            }}
          />
        </label>
        <label className={styles.row}>
          <span>{t('exchange.csvExport.encoding')}</span>
          <select
            value={options.encoding}
            onChange={(event) => {
              setOptions({ ...options, encoding: event.target.value as CsvEncodingName });
            }}
          >
            {CSV_ENCODINGS.map((encoding) => (
              <option key={encoding} value={encoding}>
                {encoding}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t('exchange.csvExport.options')}</legend>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.stripNewlines}
            onChange={(event) => {
              setOptions({ ...options, stripNewlines: event.target.checked });
            }}
          />
          {t('exchange.csvExport.stripNewlines')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.excelCompatible}
            onChange={(event) => {
              setOptions({ ...options, excelCompatible: event.target.checked });
            }}
          />
          {t('exchange.csvExport.excel')}
        </label>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t('exchange.csvExport.outputFiles')}</legend>
        <ul className={styles.names} aria-label={t('exchange.csvExport.outputFiles')}>
          {csvFileNames(options.prefix).map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </fieldset>
      {exporting ? (
        <p role="status" className={styles.status}>
          {t('exchange.csvExport.exporting')}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
