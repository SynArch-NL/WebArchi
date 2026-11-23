// The model library, the start screen: the stored models, with opening, exporting, importing,
// creating an empty model, and deleting a model. Archi's counterpart is opening and saving model
// files; the library replaces the file system. A new model opens in its workbench, which renames
// it at once (NewArchimateModelAction). Deleting a model is not undoable, as closing a model in
// Archi is not, so the library asks first. An import that Archi's model checker refuses shows
// Archi's "Error in model"; the warnings of an accepted import show before its model opens. Export
// is a menu of the formats, as Archi's File ▸ Export (iteration 17): the .archimate file, and the
// Open Exchange file through Archi's export dialog. The import takes an .archimate file or an Open
// Exchange file, which the app-api recognises, and an .architemplate file, whose model it stores
// as a new model. "New Model From Template..." opens Archi's gallery of the templates, with its
// template manager.

import type { ImportResponse } from '@webarchi/app-api-client';
import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ImportError,
  exportUrl,
  useCreateModel,
  useDeleteModel,
  useImportModel,
  useModels,
} from '../api/queries.ts';
import { AccessDialog } from '../access/AccessDialog.tsx';
import { useGiveAccess } from '../access/accessApi.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { ExchangeDialogs } from '../exchange/ExchangeDialogs.tsx';
import { openCsvExport, openExchangeExport } from '../exchange/exchangeDialogs.ts';
import { ContextMenu } from '../menu/ContextMenu.tsx';
import { hrefOf, navigate } from '../routing.ts';
import { useSessionUser } from '../session/SessionGate.tsx';
import { UserMenu } from '../session/UserMenu.tsx';
import { StatusPanel } from '../StatusPanel.tsx';
import { NewModelFromTemplateDialog } from '../templates/NewModelFromTemplateDialog.tsx';
import { TemplateManagerDialog } from '../templates/TemplateManagerDialog.tsx';
import { useCreateFromTemplate } from '../templates/templatesApi.ts';
import { ImportWarningsDialog, ModelErrorDialog } from './ImportReport.tsx';
import styles from './ModelLibrary.module.css';
import { takeLostAccess } from '../model/lostAccess.ts';
import { markCreated } from './newModel.ts';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Saves the .archimate file of a model, as the export link did. */
function downloadArchimate(modelId: string): void {
  const link = document.createElement('a');
  link.href = exportUrl(modelId);
  link.download = '';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

export function ModelLibrary() {
  const { t, i18n } = useTranslation();
  const models = useModels();
  const importModel = useImportModel();
  const createModel = useCreateModel();
  const deleteModel = useDeleteModel();
  const createFromTemplate = useCreateFromTemplate();
  /** Which of Archi's template dialogs is open: the gallery, or the manager over it. */
  const [templates, setTemplates] = useState<'none' | 'gallery' | 'manager'>('none');
  /** The model whose "Access..." dialog is open (ADR-0016). */
  const [access, setAccess] = useState<
    { readonly id: string; readonly name: string } | undefined
  >();
  const user = useSessionUser();
  const giveMyself = useGiveAccess();
  /** The model whose workbench sent the user here because the access to it was lost. */
  const [lost] = useState(() => takeLostAccess());
  const [deleting, setDeleting] = useState<{ id: string; name: string } | undefined>(undefined);
  const [deleted, setDeleted] = useState<{ id: string; name: string } | undefined>(undefined);
  /** The model whose Export menu is open, and where. */
  const [exportMenu, setExportMenu] = useState<
    { id: string; name: string; at: { x: number; y: number } } | undefined
  >(undefined);
  /** The warnings of an accepted import, shown once before its model opens. */
  const [warned, setWarned] = useState<{ id: string; fileName: string; result: ImportResponse }>();
  /** Whether the "Error in model" of the last refused import was closed. */
  const [errorSeen, setErrorSeen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const importFile = (file: File) => {
    setErrorSeen(false);
    importModel.mutate(file, {
      onSuccess: (result) => {
        if (result.warnings.length > 0) {
          setWarned({ id: result.id, fileName: file.name, result });
        } else {
          navigate({ screen: 'workbench', modelId: result.id });
        }
      },
    });
  };
  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file !== undefined) {
      importFile(file);
    }
  };

  const importFileName = importModel.variables?.name ?? '';
  const importIssues =
    importModel.error instanceof ImportError ? (importModel.error.issues ?? []) : [];
  const refused =
    importModel.error instanceof ImportError && importModel.error.code === 'ModelCheckFailed'
      ? importModel.error
      : undefined;

  return (
    <div className={styles.library}>
      <header className={styles.header}>
        <div>
          <div className={styles.layers} aria-hidden="true">
            <span className={styles.business} />
            <span className={styles.application} />
            <span className={styles.technology} />
          </div>
          <h1>{t('app.title')}</h1>
          <p className={styles.tagline}>{t('app.tagline')}</p>
        </div>
        <UserMenu />
      </header>

      <main className={styles.main}>
        <section aria-labelledby="library-heading" className={styles.panel}>
          <div className={styles.titleRow}>
            <h2 id="library-heading">{t('library.heading')}</h2>
            <button
              type="button"
              className={styles.secondary}
              disabled={createModel.isPending}
              onClick={() => {
                createModel.mutate(undefined, {
                  onSuccess: (result) => {
                    markCreated(result.id);
                    navigate({ screen: 'workbench', modelId: result.id });
                  },
                });
              }}
            >
              {t('library.newModel')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={createFromTemplate.isPending}
              onClick={() => {
                setTemplates('gallery');
              }}
            >
              {t('templates.menu.newModel')}
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={importModel.isPending}
              onClick={() => fileInput.current?.click()}
            >
              {t('library.import')}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".archimate,.xml,.architemplate"
              className={styles.fileInput}
              aria-label={t('library.import')}
              onChange={onFile}
            />
          </div>
          <p className={styles.intro}>{t('library.intro')}</p>

          <div role="status" aria-live="polite" className={styles.importStatus}>
            {createModel.isPending || createFromTemplate.isPending ? t('library.creating') : null}
            {createFromTemplate.isError ? (
              <p className={styles.error}>
                {t('library.createFailed', { message: errorMessage(createFromTemplate.error) })}
              </p>
            ) : null}
            {createModel.isError ? (
              <p className={styles.error}>
                {t('library.createFailed', { message: errorMessage(createModel.error) })}
              </p>
            ) : null}
            {deleteModel.isPending && deleted !== undefined
              ? t('library.deleting', { name: deleted.name })
              : null}
            {deleteModel.isError && deleted !== undefined ? (
              <p className={styles.error}>
                {t('library.deleteFailed', {
                  name: deleted.name,
                  message: errorMessage(deleteModel.error),
                })}
              </p>
            ) : null}
            {lost === undefined ? null : (
              <p className={styles.notice}>
                {t(lost.deleted ? 'library.deletedElsewhere' : 'library.lostAccess', {
                  name: lost.name,
                })}
              </p>
            )}
            {giveMyself.isError ? (
              <p className={styles.error}>
                {t('library.giveMyselfFailed', {
                  name:
                    models.data?.items.find((item) => item.id === giveMyself.variables.modelId)
                      ?.name ?? '',
                  message: errorMessage(giveMyself.error),
                })}
              </p>
            ) : null}
            {importModel.isPending ? t('library.importing', { fileName: importFileName }) : null}
            {importModel.isError ? (
              <div className={styles.error}>
                <p>
                  {t('library.importFailed', {
                    fileName: importFileName,
                    message: errorMessage(importModel.error),
                  })}
                </p>
                {importIssues.length > 0 && refused === undefined ? (
                  <details>
                    <summary>{t('library.importIssues')}</summary>
                    <ul>
                      {importIssues.slice(0, 20).map((issue, index) => (
                        <li key={index}>
                          <code>{issue.code}</code> {issue.message}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : null}
          </div>

          {models.isPending ? <p className={styles.state}>{t('library.loading')}</p> : null}
          {models.isError ? (
            <p className={styles.error} role="alert">
              {t('library.failed', { message: errorMessage(models.error) })}
            </p>
          ) : null}
          {models.isSuccess && models.data.items.length === 0 ? (
            <p className={styles.state}>{t('library.empty')}</p>
          ) : null}
          {models.isSuccess && models.data.items.length > 0 ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t('library.columns.name')}</th>
                  <th scope="col">{t('library.columns.source')}</th>
                  <th scope="col">{t('library.columns.importedAt')}</th>
                  <th scope="col">{t('library.columns.access')}</th>
                  <th scope="col">
                    <span className={styles.hidden}>{t('library.columns.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {models.data.items.map((model) => {
                  // What the row offers follows `access` alone: the web decides nothing (ADR-0016).
                  const role = model.access.role;
                  const reads = role !== null;
                  return (
                    <tr key={model.id} className={reads ? undefined : styles.noAccess}>
                      <th scope="row">
                        {reads ? (
                          <a href={hrefOf({ screen: 'workbench', modelId: model.id })}>
                            {model.name}
                          </a>
                        ) : (
                          model.name
                        )}
                      </th>
                      <td>{model.source ?? t('library.noSource')}</td>
                      <td>
                        {model.importedAt === undefined
                          ? ''
                          : dateFormat.format(new Date(model.importedAt))}
                      </td>
                      <td>{t(`library.role.${role ?? 'none'}`)}</td>
                      <td className={styles.actions}>
                        {reads ? (
                          <a
                            href={hrefOf({ screen: 'workbench', modelId: model.id })}
                            aria-label={t('library.openModel', { name: model.name })}
                          >
                            {t('library.open')}
                          </a>
                        ) : null}
                        {reads ? (
                          <button
                            type="button"
                            className={styles.link}
                            aria-label={t('library.exportModel', { name: model.name })}
                            aria-haspopup="menu"
                            onClick={(event) => {
                              const box = event.currentTarget.getBoundingClientRect();
                              setExportMenu({
                                id: model.id,
                                name: model.name,
                                at: { x: box.left, y: box.bottom },
                              });
                            }}
                          >
                            {t('library.export')}
                          </button>
                        ) : null}
                        {role === 'owner' ? (
                          <button
                            type="button"
                            className={styles.link}
                            aria-label={t('library.deleteModel', { name: model.name })}
                            disabled={deleteModel.isPending}
                            onClick={() => {
                              setDeleting({ id: model.id, name: model.name });
                            }}
                          >
                            {t('library.delete')}
                          </button>
                        ) : null}
                        {model.access.manage ? (
                          <button
                            type="button"
                            className={styles.link}
                            aria-label={t('library.accessTo', { name: model.name })}
                            onClick={() => {
                              setAccess({ id: model.id, name: model.name });
                            }}
                          >
                            {t('library.access')}
                          </button>
                        ) : null}
                        {!reads && model.access.manage && user !== undefined ? (
                          <button
                            type="button"
                            className={styles.link}
                            aria-label={t('library.giveMyselfTo', { name: model.name })}
                            disabled={giveMyself.isPending}
                            onClick={() => {
                              giveMyself.mutate({
                                modelId: model.id,
                                userId: user.id,
                                role: 'reader',
                              });
                            }}
                          >
                            {t('library.giveMyself')}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : null}
        </section>
        <StatusPanel />
      </main>
      {access === undefined ? null : (
        <AccessDialog
          modelId={access.id}
          name={access.name}
          onClose={() => {
            setAccess(undefined);
          }}
        />
      )}
      {exportMenu === undefined ? null : (
        <ContextMenu
          label={t('library.exportModel', { name: exportMenu.name })}
          at={exportMenu.at}
          entries={[
            { kind: 'action', id: 'archimate', label: t('exchange.menu.exportArchimate') },
            { kind: 'action', id: 'exchange', label: t('exchange.menu.exportExchange') },
            { kind: 'action', id: 'csv', label: t('exchange.menu.exportCsv') },
          ]}
          onChoose={(id) => {
            const { id: modelId, name } = exportMenu;
            setExportMenu(undefined);
            if (id === 'archimate') {
              downloadArchimate(modelId);
            } else if (id === 'csv') {
              openCsvExport(modelId, name);
            } else {
              openExchangeExport(modelId, name);
            }
          }}
          onClose={() => {
            setExportMenu(undefined);
          }}
        />
      )}
      <ExchangeDialogs />
      {templates === 'none' ? null : (
        <NewModelFromTemplateDialog
          busy={createFromTemplate.isPending}
          onCreate={(templateId) => {
            createFromTemplate.mutate(templateId, {
              onSuccess: (result) => {
                setTemplates('none');
                markCreated(result.id);
                navigate({ screen: 'workbench', modelId: result.id });
              },
              onError: () => {
                setTemplates('none');
              },
            });
          }}
          onOpenFile={(file) => {
            setTemplates('none');
            importFile(file);
          }}
          onManage={() => {
            setTemplates('manager');
          }}
          onCancel={() => {
            setTemplates('none');
          }}
        />
      )}
      {templates === 'manager' ? (
        <TemplateManagerDialog
          onClose={() => {
            setTemplates('gallery');
          }}
        />
      ) : null}
      {deleting === undefined ? null : (
        <ConfirmDialog
          title={t('library.deleteTitle')}
          question={t('library.deleteQuestion', { name: deleting.name })}
          onConfirm={() => {
            setDeleting(undefined);
            setDeleted(deleting);
            deleteModel.mutate(deleting.id);
          }}
          onCancel={() => {
            setDeleting(undefined);
          }}
        />
      )}
      {refused !== undefined && !errorSeen ? (
        <ModelErrorDialog
          model={refused.model ?? importFileName}
          messages={(refused.issues ?? []).map((issue) => issue.message)}
          onClose={() => {
            setErrorSeen(true);
          }}
        />
      ) : null}
      {warned === undefined ? null : (
        <ImportWarningsDialog
          fileName={warned.fileName}
          warnings={warned.result.warnings}
          onOpen={() => {
            const { id } = warned;
            setWarned(undefined);
            navigate({ screen: 'workbench', modelId: id });
          }}
        />
      )}
    </div>
  );
}
