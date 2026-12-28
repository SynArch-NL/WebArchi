// The library of the touch shell (touch-shell-plan §2.7, T2 and T9): the models that the user may
// reach, with the user's role, as rows large enough for a finger; a tap opens the model. It does
// what the classic library does, with the same shared code and dialogs:
// - `+` in the bar: New Empty Model, New Model From Template… with the template gallery and its
//   manager, and Import File… of an .archimate, Open Exchange, or .architemplate file, whose
//   problems, refusal, or warnings it reports (`exchange/fileImport.ts`, `ImportReport.tsx`);
// - a model's `⋯`: its exports (`exchange/modelExports.ts`), Delete for an owner, asked first,
//   Access… with the model's grants for whoever manages its access (`access/AccessDialog.tsx`,
//   T10), and Give Myself Access where that user has no role;
// - the system status of the app-api and HealthyData below the list.
// A new model opens at once, at its first view with its name ready to change (`model/newModel.ts`).
// A model whose access was lost while it was open is named once, as the classic library names it.

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AccessDialog } from '../access/AccessDialog.tsx';
import { useGiveAccess } from '../access/accessApi.ts';
import { laterFailures, panelReads } from '../api/panelReads.ts';
import { useDeleteModel, useModels } from '../api/queries.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { ExchangeDialogs } from '../exchange/ExchangeDialogs.tsx';
import { useFileImport } from '../exchange/fileImport.ts';
import { ImportReports } from '../exchange/ImportReport.tsx';
import {
  exportModel,
  isModelExport,
  MODEL_EXPORTS,
  type ModelExport,
} from '../exchange/modelExports.ts';
import { KeptControls, NotReadAgain } from '../KeptContent.tsx';
import { useLeftModel } from '../model/lostAccess.ts';
import { useNewModel } from '../model/newModel.ts';
import { hrefOf } from '../routing.ts';
import { useSessionUser } from '../session/SessionGate.tsx';
import { StatusPanel } from '../StatusPanel.tsx';
import { NewModelFromTemplateDialog } from '../templates/NewModelFromTemplateDialog.tsx';
import { TemplateManagerDialog } from '../templates/TemplateManagerDialog.tsx';
import { cls } from './classes.ts';
import { PointMenu, type MenuEntry } from './PointMenu.tsx';
import { TouchBar } from './TouchBar.tsx';

/** The labels of the exports in a model's `⋯`, which name the export in a menu of their own. */
const EXPORT_LABELS = {
  archimate: 'touch.library.exportArchimate',
  exchange: 'touch.library.exportExchange',
  csv: 'touch.library.exportCsv',
} as const satisfies Record<ModelExport, string>;

/** A model of the list, as its menu needs it. */
interface ListedModel {
  readonly id: string;
  readonly name: string;
  readonly role: string | null;
  /** Whether the user manages the model's access (ADR-0016). */
  readonly manage: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function TouchLibrary() {
  const { t } = useTranslation();
  const models = useModels();
  const { failed, unanswered } = panelReads(models);
  const kept = unanswered.length > 0;
  const imports = useFileImport();
  const create = useNewModel();
  const deleteModel = useDeleteModel();
  const user = useSessionUser();
  const giveMyself = useGiveAccess();
  /** The model whose Access… dialog is open. */
  const [access, setAccess] = useState<ListedModel | undefined>(undefined);
  const leftModel = useLeftModel();
  /** Where the menu of `+` was asked. */
  const [newAt, setNewAt] = useState<{ x: number; y: number } | undefined>(undefined);
  /** The model whose `⋯` menu is open, and where. */
  const [menu, setMenu] = useState<
    { readonly at: { x: number; y: number }; readonly model: ListedModel } | undefined
  >(undefined);
  /** Which template dialog is open: the gallery, or the manager over it. */
  const [templates, setTemplates] = useState<'none' | 'gallery' | 'manager'>('none');
  /** The model whose deletion is asked, and the model being deleted, for its status. */
  const [deleting, setDeleting] = useState<ListedModel | undefined>(undefined);
  const [deleted, setDeleted] = useState<ListedModel | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);

  const newEntries: MenuEntry[] = [
    { id: 'empty', label: t('touch.library.newEmpty'), disabled: kept || create.emptyPending },
    {
      id: 'template',
      label: t('touch.library.newFromTemplate'),
      disabled: kept || create.templatePending,
    },
    { id: 'import', label: t('touch.library.importFile'), disabled: kept || imports.pending },
  ];
  const modelEntries = (model: ListedModel): MenuEntry[] => [
    // What the menu offers follows `access` alone: the web decides nothing (ADR-0016).
    ...(model.role === null
      ? []
      : MODEL_EXPORTS.map((each) => ({ id: each.id, label: t(EXPORT_LABELS[each.id]) }))),
    ...(model.manage
      ? [{ id: 'access', label: t('touch.library.access'), separated: model.role !== null }]
      : []),
    ...(model.role === null && model.manage && user !== undefined
      ? [
          {
            id: 'giveMyself',
            label: t('touch.library.giveMyself'),
            disabled: kept || giveMyself.isPending,
          },
        ]
      : []),
    ...(model.role === 'owner'
      ? [
          {
            id: 'delete',
            label: t('touch.library.delete'),
            separated: true,
            disabled: kept || deleteModel.isPending,
          },
        ]
      : []),
  ];

  return (
    <div className={cls('shell')}>
      <TouchBar
        title={<h1 className={cls('barHeading')}>{t('touch.models')}</h1>}
        end={
          <button
            type="button"
            className={cls('barButton')}
            aria-label={t('touch.library.new')}
            aria-haspopup="menu"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setNewAt({ x: box.left, y: box.bottom });
            }}
          >
            <span aria-hidden="true">+</span>
          </button>
        }
      />
      <input
        ref={fileInput}
        type="file"
        accept=".archimate,.xml,.architemplate"
        hidden
        aria-label={t('library.import')}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file !== undefined && !kept) {
            imports.importFile(file);
          }
        }}
      />
      <main className={cls('page')}>
        <div role="status" aria-live="polite" className={cls('libraryStatus')}>
          {create.emptyPending || create.templatePending ? (
            <p className={cls('muted')}>{t('library.creating')}</p>
          ) : null}
          {[create.emptyError, create.templateError].map((error, index) =>
            error === undefined ? null : (
              <p key={index} className={cls('error')}>
                {t('library.createFailed', { message: errorMessage(error) })}
              </p>
            ),
          )}
          {deleteModel.isPending && deleted !== undefined ? (
            <p className={cls('muted')}>{t('library.deleting', { name: deleted.name })}</p>
          ) : null}
          {deleteModel.isError && deleted !== undefined ? (
            <p className={cls('error')}>
              {t('library.deleteFailed', {
                name: deleted.name,
                message: errorMessage(deleteModel.error),
              })}
            </p>
          ) : null}
          {giveMyself.isError ? (
            <p className={cls('error')}>
              {t('library.giveMyselfFailed', {
                name:
                  models.data?.items.find((item) => item.id === giveMyself.variables.modelId)
                    ?.name ?? '',
                message: errorMessage(giveMyself.error),
              })}
            </p>
          ) : null}
          {leftModel === undefined ? null : <p className={cls('notice')}>{leftModel}</p>}
          {imports.pending ? (
            <p className={cls('muted')}>{t('library.importing', { fileName: imports.fileName })}</p>
          ) : null}
          {imports.error === undefined ? null : (
            <div className={cls('error')}>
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
        {failed !== undefined ? (
          <p role="alert" className={cls('error')}>
            {t('touch.library.failed', { message: failed.message })}
          </p>
        ) : models.data === undefined ? (
          <p role="status" className={cls('muted')}>
            {t('touch.library.loading')}
          </p>
        ) : models.data.items.length === 0 ? (
          <p className={cls('muted')}>{t('touch.library.empty')}</p>
        ) : (
          <ul className={cls('rows')} aria-label={t('touch.models')}>
            {models.data.items.map((model) => {
              const role = t(`library.role.${model.access.role ?? 'none'}`);
              const listed: ListedModel = {
                id: model.id,
                name: model.name,
                role: model.access.role,
                manage: model.access.manage,
              };
              const content = (
                <>
                  <span className={cls('rowText')}>{model.name}</span>
                  <span className={cls('rowAside')}>{role}</span>
                </>
              );
              // A model that the user administers without a role is listed, not opened, as in
              // the classic library; its `⋯` gives the user access.
              return (
                <li key={model.id} className={cls('pickRow')}>
                  {model.access.role === null ? (
                    <span className={cls('row')}>{content}</span>
                  ) : (
                    <a
                      className={cls('row')}
                      href={hrefOf({ screen: 'workbench', modelId: model.id })}
                      aria-label={t('touch.library.model', { name: model.name, role })}
                    >
                      {content}
                    </a>
                  )}
                  {modelEntries(listed).length === 0 ? null : (
                    <button
                      type="button"
                      className={cls('barButton')}
                      aria-label={t('touch.library.actions', { name: model.name })}
                      aria-haspopup="menu"
                      onClick={(event) => {
                        const box = event.currentTarget.getBoundingClientRect();
                        setMenu({ at: { x: box.left, y: box.bottom }, model: listed });
                      }}
                    >
                      <span aria-hidden="true">⋯</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <NotReadAgain unanswered={unanswered} />
        <StatusPanel />
      </main>
      <PointMenu
        at={newAt}
        label={t('touch.library.new')}
        entries={newEntries}
        onAction={(id) => {
          if (id === 'empty') {
            create.empty();
          } else if (id === 'template') {
            setTemplates('gallery');
          } else if (id === 'import') {
            fileInput.current?.click();
          }
        }}
        onClose={() => {
          setNewAt(undefined);
        }}
      />
      <PointMenu
        at={menu?.at}
        label={
          menu === undefined
            ? t('touch.models')
            : t('touch.library.actions', { name: menu.model.name })
        }
        entries={menu === undefined ? [] : modelEntries(menu.model)}
        onAction={(id) => {
          if (menu === undefined) {
            return;
          }
          const { model } = menu;
          if (id === 'delete') {
            setDeleting(model);
          } else if (id === 'access') {
            setAccess(model);
          } else if (id === 'giveMyself' && user !== undefined) {
            giveMyself.mutate({ modelId: model.id, userId: user.id, role: 'reader' });
          } else if (isModelExport(id)) {
            exportModel(id, model.id, model.name);
          }
        }}
        onClose={() => {
          setMenu(undefined);
        }}
      />
      <ExchangeDialogs />
      {access === undefined ? null : (
        <AccessDialog
          modelId={access.id}
          name={access.name}
          onClose={() => {
            setAccess(undefined);
          }}
        />
      )}
      {/* What makes or deletes a model waits with the list of the models (#596). */}
      <KeptControls unanswered={laterFailures(models)}>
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
      </KeptControls>
      {templates === 'manager' ? (
        <TemplateManagerDialog
          onClose={() => {
            setTemplates('gallery');
          }}
        />
      ) : null}
      <ImportReports state={imports} />
    </div>
  );
}
