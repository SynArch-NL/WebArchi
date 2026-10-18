// Archi's Status Log after an import of a model (com.archimatetool.modelimporter/…/StatusDialog.java
// and StatusMessage.java; Archi's own code, MIT): every line with "[Info]" or "[Warn]" before its
// message, Information and Warnings to show or hide each level (each enabled and on only when the
// log has lines of it), "Nothing updated." for an empty log, Copy to Clipboard, and Close.

import type { OperationResult } from '@webarchi/app-api-client';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import styles from './ExchangeDialogs.module.css';

export type StatusLine = NonNullable<OperationResult['importLog']>[number];

/** The level of a line as Archi shows it: [Info] or [Warn]. */
function levelText(line: StatusLine, t: TFunction): string {
  return t(line.level === 'warning' ? 'exchange.status.warn' : 'exchange.status.info');
}

/** The message of a line with its labels, in Archi's words. */
function messageText(line: StatusLine, t: TFunction): string {
  return t(`exchange.status.messages.${line.code}`, {
    defaultValue: line.code,
    a: line.labels[0] ?? '',
    b: line.labels[1] ?? '',
    c: line.labels[2] ?? '',
  });
}

/** The text of a line as Archi shows it: the level, then the message with its labels. */
export function statusText(line: StatusLine, t: TFunction): string {
  return `${levelText(line, t)} ${messageText(line, t)}`;
}

/** Whether the page may write text to the clipboard: only in a secure context. */
function canCopyText(): boolean {
  return window.isSecureContext;
}

export function StatusLogDialog({
  lines,
  onClose,
}: {
  lines: readonly StatusLine[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const hasInfo = lines.some((line) => line.level === 'info');
  const hasWarnings = lines.some((line) => line.level === 'warning');
  const [showInfo, setShowInfo] = useState(hasInfo);
  const [showWarnings, setShowWarnings] = useState(hasWarnings);
  const shown = lines.filter((line) => (line.level === 'info' ? showInfo : showWarnings));
  const texts = shown.map((line) => statusText(line, t));

  return (
    <ConfirmDialog
      title={t('exchange.status.title')}
      question={t('exchange.status.heading')}
      confirmLabel={t('exchange.status.close')}
      single
      onConfirm={onClose}
      onCancel={onClose}
    >
      <div className={styles.log} role="log" aria-label={t('exchange.status.heading')}>
        {lines.length === 0 ? (
          <p>{t('exchange.status.nothing')}</p>
        ) : (
          shown.map((line, index) => (
            <p key={index}>
              <span className={line.level === 'warning' ? styles.warn : styles.info}>
                {levelText(line, t)}
              </span>{' '}
              {messageText(line, t)}
            </p>
          ))
        )}
      </div>
      <div className={styles.filters}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={showInfo}
            disabled={!hasInfo}
            onChange={(event) => {
              setShowInfo(event.target.checked);
            }}
          />
          {t('exchange.status.information')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={showWarnings}
            disabled={!hasWarnings}
            onChange={(event) => {
              setShowWarnings(event.target.checked);
            }}
          />
          {t('exchange.status.warnings')}
        </label>
        <button
          type="button"
          className={styles.button}
          // The clipboard is there in a secure context only (HTTPS or localhost), not on the
          // preview's address on the local network.
          disabled={!canCopyText()}
          title={canCopyText() ? undefined : t('exchange.status.copyUnavailable')}
          onClick={() => {
            void navigator.clipboard
              .writeText(lines.length === 0 ? t('exchange.status.nothing') : texts.join('\n'))
              .catch(() => undefined);
          }}
        >
          {t('exchange.status.copy')}
        </button>
      </div>
    </ConfirmDialog>
  );
}
