// Archi's "Export Model" to an Open Exchange file, rebuilt as one dialog after its wizard
// (org.opengroup.archimate.xmlexchange/…/wizard/ExportToXMLWizard.java, ExportToXMLPage.java,
// ExportToXMLPageMetadata.java, and XMLExchangeExportHandler.java; Archi's own code, MIT):
// - "Export As": the file name, the model's name with .xml; Archi's Choose... is the browser's
//   download;
// - "Options": Include Folder Organization, Validate after export, and the language code; Archi's
//   "Copy XSD schema files to target location" has no counterpart, as a browser saves one file;
// - the metadata of Archi's second page: the 15 Dublin Core terms with a value each, and Clear All;
// - Save, which Archi's handler names the Finish button, refused without a file name ("Provide a
//   file name"); the options are kept for the next export, as Archi keeps them on Finish;
// - "Error Exporting" with the app-api's message and the problems of the XSD validation, where
//   Archi shows the validator's message.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import styles from './ExchangeDialogs.module.css';
import {
  DUBLIN_CORE_TERMS,
  ExchangeExportError,
  exchangeExportOptions,
  exchangeFileName,
  exportExchangeFile,
  setExchangeExportOptions,
  type DublinCoreTerm,
  type ExchangeExportOptions,
} from './exportExchange.ts';
import { ISO_LANGUAGES } from './languages.ts';

export function ExportExchangeDialog({
  modelId,
  modelName,
  onClose,
}: {
  modelId: string;
  modelName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<ExchangeExportOptions>(exchangeExportOptions);
  const [fileName, setFileName] = useState(() => exchangeFileName(modelName));
  const [exporting, setExporting] = useState(false);
  const [failure, setFailure] = useState<ExchangeExportError | undefined>(undefined);

  const setMetadata = (term: DublinCoreTerm, value: string) => {
    setOptions({ ...options, metadata: { ...options.metadata, [term]: value } });
  };
  const missingName = fileName.trim() === '';

  if (failure !== undefined) {
    return (
      <ConfirmDialog
        title={t('exchange.export.title')}
        question={t('exchange.export.failed', { message: failure.message })}
        confirmLabel={t('exchange.export.ok')}
        single
        onConfirm={onClose}
        onCancel={onClose}
      >
        {failure.issues.length > 0 ? (
          <ul className={styles.issues}>
            {failure.issues.slice(0, 20).map((issue, index) => (
              <li key={index}>
                {issue.line === undefined
                  ? issue.message
                  : t('exchange.export.issueAt', { line: issue.line, message: issue.message })}
              </li>
            ))}
          </ul>
        ) : null}
      </ConfirmDialog>
    );
  }

  return (
    <ConfirmDialog
      title={t('exchange.export.title')}
      question={t('exchange.export.description')}
      confirmLabel={t('exchange.export.save')}
      cancelLabel={t('exchange.export.cancel')}
      confirmDisabled={missingName || exporting}
      onConfirm={() => {
        setExchangeExportOptions(options);
        setExporting(true);
        exportExchangeFile(modelId, options, fileName).then(
          () => {
            onClose();
          },
          (error: unknown) => {
            setExporting(false);
            setFailure(
              error instanceof ExchangeExportError
                ? error
                : new ExchangeExportError(error instanceof Error ? error.message : String(error)),
            );
          },
        );
      }}
      // The export runs to its end once started, as an import does: Cancel waits for it.
      onCancel={() => {
        if (!exporting) {
          onClose();
        }
      }}
    >
      <fieldset className={styles.group}>
        <legend>{t('exchange.export.exportAs')}</legend>
        <label className={styles.row}>
          <span>{t('exchange.export.file')}</span>
          <input
            type="text"
            value={fileName}
            onChange={(event) => {
              setFileName(event.target.value);
            }}
          />
        </label>
        {missingName ? <p className={styles.problem}>{t('exchange.export.noFileName')}</p> : null}
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t('exchange.export.options')}</legend>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.organizations}
            onChange={(event) => {
              setOptions({ ...options, organizations: event.target.checked });
            }}
          />
          {t('exchange.export.organizations')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={options.validate}
            onChange={(event) => {
              setOptions({ ...options, validate: event.target.checked });
            }}
          />
          {t('exchange.export.validate')}
        </label>
        <label className={styles.row}>
          <span>{t('exchange.export.language')}</span>
          <select
            value={options.language}
            onChange={(event) => {
              setOptions({ ...options, language: event.target.value });
            }}
          >
            {ISO_LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>{t('exchange.export.metadata')}</legend>
        <table className={styles.metadata}>
          <thead>
            <tr>
              <th scope="col">{t('exchange.export.name')}</th>
              <th scope="col">{t('exchange.export.value')}</th>
            </tr>
          </thead>
          <tbody>
            {DUBLIN_CORE_TERMS.map((term) => (
              <tr key={term}>
                <th scope="row">{t(`exchange.export.terms.${term}`)}</th>
                <td>
                  <input
                    type="text"
                    aria-label={t(`exchange.export.terms.${term}`)}
                    value={options.metadata[term]}
                    onChange={(event) => {
                      setMetadata(term, event.target.value);
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            setOptions({
              ...options,
              metadata: Object.fromEntries(DUBLIN_CORE_TERMS.map((term) => [term, ''])) as Record<
                DublinCoreTerm,
                string
              >,
            });
          }}
        >
          {t('exchange.export.clearAll')}
        </button>
      </fieldset>
      {exporting ? (
        <p role="status" className={styles.status}>
          {t('exchange.export.exporting')}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
