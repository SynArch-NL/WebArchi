// Archi's "Save As Template" (com.archimatetool.templates/…/impl/wizard/
// SaveArchimateModelAsTemplateWizard.java and …WizardPage.java, wizard/TemplateUtils.java and
// ModelViewsTreeViewer.java; Archi's own code, MIT), as one dialog: "Save Model As Template",
// "Provide the Template's file location, name, description and key thumbnail."; Name (the model's
// name to begin with), Description (its purpose), Include thumbnails (on, and possible only when
// the model has views), and the Key thumbnail: the views of the model, the first chosen, with a
// preview of the view chosen. Save renders a thumbnail of every view, the key view as 1 and the
// others as 2 to 50 in their order, and stores the template; "Provide a template name" without a
// name; "Error in model! Please check the error log." and other refusals show in "Save As
// Template".
// Where WebArchi differs (the refinement of iteration 17): no file and no collection page, as the
// template is stored in the dataset; the views are listed and numbered in the order of the model
// tree, where Archi numbers them in the order of the model's contents.

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { folderQuery, treeQuery, uncancelled, useModel } from '../api/queries.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { base64OfFile } from '../exchange/importModel.ts';
import styles from '../exchange/ExchangeDialogs.module.css';
import own from './TemplateDialogs.module.css';
import { saveAsTemplate, templateKeys } from './templatesApi.ts';
import { thumbnailNumbers, thumbnailPng, viewScene } from './thumbnails.ts';

interface ViewEntry {
  readonly id: string;
  readonly label: string;
  readonly depth: number;
}

/** The views of the model in the order of its tree, with the folders they are in. */
async function viewsOf(client: QueryClient, modelId: string): Promise<ViewEntry[]> {
  const tree = await uncancelled(() => client.query(treeQuery(modelId)));
  const diagrams = tree.items.find((item) => item.folderType === 'diagrams');
  if (diagrams === undefined) {
    return [];
  }
  const found: ViewEntry[] = [];
  const visit = async (folderId: string, depth: number) => {
    const content = await uncancelled(() => client.query(folderQuery(modelId, folderId)));
    for (const item of content.items) {
      if (item.kind === 'folder') {
        await visit(item.id, depth + 1);
      } else if (item.kind === 'view') {
        found.push({ id: item.id, label: item.label, depth });
      }
    }
  };
  await visit(diagrams.id, 0);
  return found;
}

type Phase =
  | { readonly kind: 'edit' }
  | { readonly kind: 'saving'; readonly done: number; readonly total: number }
  | { readonly kind: 'failed'; readonly message: string };

export function SaveAsTemplateDialog({
  modelId,
  onClose,
}: {
  readonly modelId: string;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const model = useModel(modelId);
  const [name, setName] = useState<string | undefined>(undefined);
  const [description, setDescription] = useState<string | undefined>(undefined);
  const [views, setViews] = useState<ViewEntry[] | undefined>(undefined);
  const [include, setInclude] = useState(true);
  const [key, setKey] = useState<string | undefined>(undefined);
  const [preview, setPreview] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' });

  useEffect(() => {
    let active = true;
    void viewsOf(client, modelId)
      .then((found) => {
        if (active) {
          setViews(found);
          setKey((current) => current ?? found[0]?.id);
        }
      })
      .catch(() => {
        if (active) {
          setViews([]);
        }
      });
    return () => {
      active = false;
    };
  }, [client, modelId]);

  // The preview of the key view, drawn as its thumbnail (createThumbnailPreviewImage).
  useEffect(() => {
    if (key === undefined || !include) {
      setPreview(undefined);
      return;
    }
    let active = true;
    let url: string | undefined;
    void viewScene(client, modelId, key)
      .then((scene) => thumbnailPng(scene, 240, false))
      .then((blob) => {
        if (active) {
          url = URL.createObjectURL(blob);
          setPreview(url);
        }
      })
      .catch(() => {
        if (active) {
          setPreview(undefined);
        }
      });
    return () => {
      active = false;
      if (url !== undefined) {
        URL.revokeObjectURL(url);
      }
    };
  }, [client, modelId, key, include]);

  const templateName = name ?? model.data?.name ?? '';
  const templateDescription = description ?? model.data?.purpose ?? '';
  const hasViews = (views?.length ?? 0) > 0;
  const thumbnails = include && hasViews;
  const problem = templateName.trim() === '' ? t('templates.save.noName') : undefined;

  if (phase.kind === 'failed') {
    return (
      <ConfirmDialog
        title={t('templates.save.errorTitle')}
        question={phase.message}
        confirmLabel={t('templates.save.ok')}
        single
        onConfirm={onClose}
        onCancel={onClose}
      />
    );
  }

  const save = async () => {
    const numbers = thumbnails
      ? thumbnailNumbers(
          (views ?? []).map((view) => view.id),
          key,
        )
      : new Map<string, number>();
    setPhase({ kind: 'saving', done: 0, total: numbers.size });
    try {
      const rendered: { number: number; png: string }[] = [];
      for (const [viewId, number] of numbers) {
        const png = await thumbnailPng(await viewScene(client, modelId, viewId));
        rendered.push({ number, png: await base64OfFile(png) });
        setPhase({ kind: 'saving', done: rendered.length, total: numbers.size });
      }
      await saveAsTemplate({
        modelId,
        name: templateName,
        description: templateDescription,
        thumbnails: rendered,
      });
      await client.invalidateQueries({ queryKey: templateKeys.templates });
      onClose();
    } catch (error: unknown) {
      setPhase({
        kind: 'failed',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const saving = phase.kind === 'saving';
  return (
    <ConfirmDialog
      title={t('templates.save.title')}
      question={t('templates.save.message')}
      confirmLabel={t('templates.save.save')}
      cancelLabel={t('templates.save.cancel')}
      confirmDisabled={problem !== undefined || saving || views === undefined}
      onConfirm={() => {
        void save();
      }}
      onCancel={() => {
        if (!saving) {
          onClose();
        }
      }}
    >
      <fieldset className={styles.group}>
        <label className={styles.row}>
          <span>{t('templates.save.name')}</span>
          <input
            type="text"
            value={templateName}
            onChange={(event) => {
              setName(event.currentTarget.value);
            }}
          />
        </label>
        <label className={styles.row}>
          <span>{t('templates.save.description')}</span>
          <textarea
            className={own.textarea}
            rows={4}
            value={templateDescription}
            onChange={(event) => {
              setDescription(event.currentTarget.value);
            }}
          />
        </label>
        {problem === undefined ? null : <p className={styles.problem}>{problem}</p>}
      </fieldset>
      <fieldset className={styles.group}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={thumbnails}
            disabled={!hasViews}
            onChange={(event) => {
              setInclude(event.currentTarget.checked);
            }}
          />
          {t('templates.save.includeThumbnails')}
        </label>
        <span className={hasViews ? undefined : own.disabled}>
          {t('templates.save.keyThumbnail')}
        </span>
        <div className={own.keyThumbnail}>
          <ul className={own.views} role="listbox" aria-label={t('templates.save.keyThumbnail')}>
            {(views ?? []).map((view) => (
              <li
                key={view.id}
                data-view={view.id}
                role="option"
                tabIndex={thumbnails ? 0 : -1}
                aria-selected={view.id === key}
                aria-disabled={!thumbnails}
                className={own.view}
                style={{ paddingLeft: 8 + view.depth * 12 }}
                onClick={() => {
                  if (thumbnails) {
                    setKey(view.id);
                  }
                }}
                onKeyDown={(event) => {
                  if (thumbnails && (event.key === ' ' || event.key === 'Enter')) {
                    event.preventDefault();
                    setKey(view.id);
                  }
                }}
              >
                {view.label}
              </li>
            ))}
          </ul>
          <div className={own.preview}>
            {preview === undefined ? null : <img src={preview} alt={t('templates.save.preview')} />}
          </div>
        </div>
      </fieldset>
      {saving ? (
        <p role="status">
          {t('templates.save.saving', { done: String(phase.done), total: String(phase.total) })}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}
