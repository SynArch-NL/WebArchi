// The details sheet of the touch shell (touch-shell-plan §2.2): what is selected in the view, to
// read in T2. A figure of a concept shows the concept: its name and type, documentation,
// properties, its relations, and the views it is in, from the same reads as the classic shell's
// Properties panel and its Analysis tab. A figure without a concept, such as a note or a group,
// shows its text; nothing selected shows the view. Folded, the sheet shows the title only, so
// that the view keeps the screen; on a wide screen it is a panel at the side.

import { useQuery } from '@tanstack/react-query';
import { defaultName, getViewpoint } from '@webarchi/core';
import type { Scene } from '@webarchi/notation';
import { useId, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { conceptQuery, conceptViewsQuery, relationsQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { conceptTitle } from '../model/titles.ts';
import { navigate } from '../routing.ts';
import type { ViewConcept } from '../views/viewScene.ts';
import { cls } from './classes.ts';
import styles from './Touch.module.css';

const textOf = (object: Readonly<Record<string, unknown>>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

export function DetailsSheet({
  modelId,
  view,
  scene,
  concepts,
  selection,
  open,
  onOpenChange,
  toggleRef,
}: {
  modelId: string;
  /** The view's own read, for its name, viewpoint, and documentation. */
  view: Readonly<Record<string, unknown>>;
  scene: Scene;
  concepts: ReadonlyMap<string, ViewConcept>;
  selection: readonly string[];
  /** Whether the sheet shows its body, as `Details` of the menus asks too. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that folds and expands the sheet, which takes the focus when an action opens it. */
  toggleRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const bodyId = useId();
  const first = selection[0];
  const object = scene.objects.find((each) => each.id === first);
  const connection =
    object === undefined ? scene.connections.find((each) => each.id === first) : undefined;
  const conceptId = object?.elementId ?? connection?.relationshipId;
  const concept = conceptId === undefined ? undefined : concepts.get(conceptId);
  const component = object ?? connection;
  // The concept's own read gives a relationship's ends for its title, as the classic Properties
  // panel names it; until it comes, the view's read names the concept.
  const details = useQuery({
    ...conceptQuery(modelId, concept?.id ?? ''),
    enabled: concept !== undefined,
  });

  let icon: string;
  let title: string;
  let body: ReactNode;
  if (concept !== undefined) {
    icon = concept.type;
    title = conceptTitle(details.data?.id === concept.id ? details.data : concept);
    body = <ConceptDetails modelId={modelId} conceptId={concept.id} />;
  } else if (component !== undefined) {
    const type =
      object?.drawing.legend === undefined ? component.eClass : ('DiagramModelLegend' as const);
    icon = type;
    title = component.text.trim() === '' ? defaultName(component.eClass) : component.text;
    body =
      component.text.trim() === '' ? null : (
        <Section heading={t('touch.details.text')}>
          <p className={cls('prose')}>{component.text}</p>
        </Section>
      );
  } else {
    const viewpoint = textOf(view, 'viewpoint');
    icon = textOf(view, 'eClass');
    title = textOf(view, 'name') || defaultName(textOf(view, 'eClass'));
    body = (
      <>
        {textOf(view, 'eClass') === 'ArchimateDiagramModel' ? (
          <Section heading={t('touch.details.viewpoint')}>
            <p>{getViewpoint(viewpoint).name}</p>
          </Section>
        ) : null}
        <Documentation text={textOf(view, 'documentation')} />
      </>
    );
  }

  return (
    <aside
      className={open ? `${styles.sheet} ${styles.sheetOpen}` : styles.sheet}
      aria-label={t('touch.details.label')}
    >
      <div className={cls('sheetHead')}>
        <ClassIcon type={icon} className={cls('sheetIcon')} />
        <h2 className={cls('sheetTitle')}>{title}</h2>
        <button
          ref={toggleRef}
          type="button"
          className={cls('barButton')}
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={open ? t('touch.details.hide') : t('touch.details.show')}
          onClick={() => {
            onOpenChange(!open);
          }}
        >
          <span aria-hidden="true">{open ? '▾' : '▴'}</span>
        </button>
      </div>
      <div id={bodyId} className={cls('sheetBody')} hidden={!open}>
        {body}
      </div>
    </aside>
  );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className={cls('section')}>
      <h3 className={cls('sectionHeading')}>{heading}</h3>
      {children}
    </section>
  );
}

function Documentation({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <Section heading={t('touch.details.documentation')}>
      {text.trim() === '' ? (
        <p className={cls('muted')}>{t('touch.details.none')}</p>
      ) : (
        <p className={cls('prose')}>{text}</p>
      )}
    </Section>
  );
}

/** A concept's details: its documentation and properties, its relations, and its views. */
function ConceptDetails({ modelId, conceptId }: { modelId: string; conceptId: string }) {
  const { t } = useTranslation();
  const concept = useQuery(conceptQuery(modelId, conceptId));
  const relations = useQuery(relationsQuery(modelId, conceptId));
  const views = useQuery(conceptViewsQuery(modelId, conceptId));
  const failed = [concept, relations, views].find((query) => query.isError);
  if (failed?.error != null) {
    return (
      <p role="alert" className={cls('error')}>
        {t('touch.details.failed', { message: failed.error.message })}
      </p>
    );
  }
  if (!concept.isSuccess || !relations.isSuccess || !views.isSuccess) {
    return (
      <p role="status" className={cls('muted')}>
        {t('touch.details.loading')}
      </p>
    );
  }
  return (
    <>
      <Documentation text={concept.data.documentation} />
      <Section heading={t('touch.details.properties')}>
        {concept.data.properties.length === 0 ? (
          <p className={cls('muted')}>{t('touch.details.none')}</p>
        ) : (
          <dl className={cls('properties')}>
            {concept.data.properties.map((property, index) => (
              // Keys may repeat, as in Archi, so the position tells them apart.
              <div key={index} className={cls('property')}>
                <dt>{property.key}</dt>
                <dd>{property.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Section>
      <Section heading={t('touch.details.relations')}>
        {relations.data.items.length === 0 ? (
          <p className={cls('muted')}>{t('touch.details.none')}</p>
        ) : (
          <ul className={cls('list')}>
            {relations.data.items.map(({ relationship }) => (
              <li key={relationship.id} className={cls('listItem')}>
                <ClassIcon type={relationship.type} className={cls('listIcon')} />
                {relationship.text}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section heading={t('touch.details.views')}>
        <ul className={cls('list')}>
          {views.data.items.map((each) => (
            <li key={each.id}>
              <button
                type="button"
                className={cls('listButton')}
                onClick={() => {
                  navigate({ screen: 'workbench', modelId, viewId: each.id });
                }}
              >
                <ClassIcon type={each.type} className={cls('listIcon')} />
                {each.label}
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
