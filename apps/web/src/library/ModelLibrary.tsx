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

import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { useDeleteModel, useModels } from '../api/queries.ts';
import { AccessDialog } from '../access/AccessDialog.tsx';
import { useGiveAccess } from '../access/accessApi.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { ExchangeDialogs } from '../exchange/ExchangeDialogs.tsx';
import { useFileImport } from '../exchange/fileImport.ts';
import { ImportReports } from '../exchange/ImportReport.tsx';
import { exportModel, isModelExport, MODEL_EXPORTS } from '../exchange/modelExports.ts';
import { NotReadAgain } from '../KeptContent.tsx';
import { ContextMenu } from '../menu/ContextMenu.tsx';
import { hrefOf } from '../routing.ts';
import { useSessionUser } from '../session/SessionGate.tsx';
import { UserMenu } from '../session/UserMenu.tsx';
import { StatusPanel } from '../StatusPanel.tsx';
import { NewModelFromTemplateDialog } from '../templates/NewModelFromTemplateDialog.tsx';
import { TemplateManagerDialog } from '../templates/TemplateManagerDialog.tsx';
import styles from './ModelLibrary.module.css';
import screenStyles from '../Screen.module.css';
import { takeLostAccess } from '../model/lostAccess.ts';
import { useNewModel } from '../model/newModel.ts';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ModelLibrary() {
  const { t, i18n } = useTranslation();
  const models = useModels();
  const { failed, unanswered } = panelReads(models);
  const kept = unanswered.length > 0;
  const items = failed === undefined ? models.data?.items : undefined;
  const imports = useFileImport();
  const create = useNewModel();
  const deleteModel = useDeleteModel();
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
  const fileInput = useRef<HTMLInputElement>(null);
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file !== undefined && !kept) {
      imports.importFile(file);
    }
  };

  return (
    <div className={styles.library}>
      <header className={styles.header}>
        <div>
          <div className={screenStyles.layers} aria-hidden="true">
            <span className={screenStyles.business} />
            <span className={screenStyles.application} />
            <span className={screenStyles.technology} />
          </div>
          <h1>{t('app.title')}</h1>
          <p className={screenStyles.tagline}>{t('app.tagline')}</p>
        </div>
        <UserMenu />
      </header>

      <main className={styles.main}>
        <section aria-labelledby="library-heading" className={screenStyles.panel}>
          <div className={screenStyles.titleRow}>
            <h2 id="library-heading">{t('library.heading')}</h2>
            <button
              type="button"
              className={styles.secondary}
              disabled={kept || create.emptyPending}
              onClick={create.empty}
            >
              {t('library.newModel')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={kept || create.templatePending}
              onClick={() => {
                setTemplates('gallery');
              }}
            >
              {t('templates.menu.newModel')}
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={kept || imports.pending}
              onClick={() => fileInput.current?.click()}
            >
              {t('library.import')}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".archimate,.xml,.architemplate"
              className={styles.fileInput}
              disabled={kept}
              aria-label={t('library.import')}
              onChange={onFile}
            />
          </div>
          <p className={screenStyles.intro}>{t('library.intro')}</p>

          <div role="status" aria-live="polite" className={styles.importStatus}>
            {create.emptyPending || create.templatePending ? t('library.creating') : null}
            {create.templateError === undefined ? null : (
              <p className={screenStyles.error}>
                {t('library.createFailed', { message: errorMessage(create.templateError) })}
              </p>
            )}
            {create.emptyError === undefined ? null : (
              <p className={screenStyles.error}>
                {t('library.createFailed', { message: errorMessage(create.emptyError) })}
              </p>
            )}
            {deleteModel.isPending && deleted !== undefined
              ? t('library.deleting', { name: deleted.name })
              : null}
            {deleteModel.isError && deleted !== undefined ? (
              <p className={screenStyles.error}>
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
              <p className={screenStyles.error}>
                {t('library.giveMyselfFailed', {
                  name:
                    models.data?.items.find((item) => item.id === giveMyself.variables.modelId)
                      ?.name ?? '',
                  message: errorMessage(giveMyself.error),
                })}
              </p>
            ) : null}
            {imports.pending ? t('library.importing', { fileName: imports.fileName }) : null}
            {imports.error === undefined ? null : (
              <div className={screenStyles.error}>
                <p>
                  {t('library.importFailed', {
                    fileName: imports.fileName,
                    message: errorMessage(imports.error),
                  })}
                </p>
                {imports.issues.length > 0 ? (
                  <details>
                    <summary>{t('library.importIssues')}</summary>
                    <ul>
                      {imports.issues.slice(0, 20).map((issue, index) => (
                        <li key={index}>
                          <code>{issue.code}</code> {issue.message}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            )}
          </div>

          {models.isPending ? <p className={screenStyles.state}>{t('library.loading')}</p> : null}
          {failed === undefined ? null : (
            <p className={screenStyles.error} role="alert">
              {t('library.failed', { message: errorMessage(failed) })}
            </p>
          )}
          {items?.length === 0 ? <p className={screenStyles.state}>{t('library.empty')}</p> : null}
          {items !== undefined && items.length > 0 ? (
            <table className={screenStyles.table}>
              <thead>
                <tr>
                  <th scope="col">{t('library.columns.name')}</th>
                  <th scope="col">{t('library.columns.source')}</th>
                  <th scope="col">{t('library.columns.importedAt')}</th>
                  <th scope="col">{t('library.columns.access')}</th>
                  <th scope="col">
                    <span className={screenStyles.hidden}>{t('library.columns.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((model) => {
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
                      <td className={screenStyles.actions}>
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
                            className={screenStyles.link}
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
                            className={screenStyles.link}
                            aria-label={t('library.deleteModel', { name: model.name })}
                            disabled={kept || deleteModel.isPending}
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
                            className={screenStyles.link}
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
                            className={screenStyles.link}
                            aria-label={t('library.giveMyselfTo', { name: model.name })}
                            disabled={kept || giveMyself.isPending}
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
          <NotReadAgain unanswered={unanswered} />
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
          entries={MODEL_EXPORTS.map((each) => ({
            kind: 'action' as const,
            id: each.id,
            label: t(each.label),
          }))}
          onChoose={(id) => {
            const { id: modelId, name } = exportMenu;
            setExportMenu(undefined);
            if (isModelExport(id)) {
              exportModel(id, modelId, name);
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
          busy={create.templatePending}
          onCreate={(templateId) => {
            create.fromTemplate(templateId, () => {
              setTemplates('none');
            });
          }}
          onOpenFile={(file) => {
            setTemplates('none');
            imports.importFile(file);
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
          unanswered={unanswered}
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
      <ImportReports state={imports} />
    </div>
  );
}
