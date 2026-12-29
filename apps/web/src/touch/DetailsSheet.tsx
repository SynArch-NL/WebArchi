// The details sheet of the touch shell (touch-shell-plan §2.2): what is selected in the view. A
// figure of a concept shows the concept's fields to edit (#173), its properties, its relations,
// and the views it is in, as the classic shell's Properties panel and its Analysis tab
// (`ObjectDetails.tsx`); a relation chosen shows its own sheet. A figure without a concept, such as
// a note, a legend, a group, or a view reference, shows its own fields, and nothing selected shows
// the view's properties (`ViewDetails.tsx`, #174). For an editor, its `Style` tab shows the style
// of every selected component (`StyleFields.tsx`, #175). Folded, the sheet shows the title only, so
// that the view keeps the screen; on a wide screen it is a panel at the side. Below 1024 px a swipe
// on its head drags it between folded, expanded, and full, the screen under the bar (`sheetSwipe.ts`,
// #226, #229). The head's button folds the sheet from either height and expands it to expanded: full
// is reached by a swipe, as on a phone's bottom sheets (#229).

import { useQuery } from '@tanstack/react-query';
import type { ViewContent } from '@webarchi/app-api-client';
import { defaultName } from '@webarchi/core';
import type { Scene } from '@webarchi/notation';
import { useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { conceptQuery } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { KeptContent } from '../KeptContent.tsx';
import { Place } from '../model/leaving.ts';
import { conceptTitle } from '../model/titles.ts';
import { navigate } from '../routing.ts';
import type { ViewConcept } from '../views/viewScene.ts';
import { cls } from './classes.ts';
import { useExpanded } from './compact.ts';
import { ConceptDetails, type ModelObject } from './ObjectDetails.tsx';
import { StyleDetails } from './StyleFields.tsx';
import { useSheetSwipe } from './sheetSwipe.ts';
import { ComponentDetails, ViewDetails } from './ViewDetails.tsx';

const textOf = (object: Readonly<Record<string, unknown>>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/** What the details sheet shows of the selection: its details, or its style. */
export type SheetTab = 'details' | 'style';

export function DetailsSheet({
  modelId,
  content,
  unanswered,
  tab,
  onTabChange,
  scene,
  concepts,
  selection,
  selectionMade,
  selectionFields,
  canEdit,
  open,
  onOpenChange,
  onChoose,
  toggleRef,
}: {
  modelId: string;
  /** The view's read, for its name, viewpoint, and documentation, and the style of its components. */
  content: ViewContent;
  /** Why the view could not be read again (`panelReads`), for the style of its components. */
  unanswered: readonly Error[];
  /** The tab shown when components are selected. */
  tab: SheetTab;
  /** Changes the tab; without it, as for a reader, the sheet shows the details alone. */
  onTabChange?: ((tab: SheetTab) => void) | undefined;
  scene: Scene;
  concepts: ReadonlyMap<string, ViewConcept>;
  selection: readonly string[];
  /** The keys of the selection as the user made it, and of its style fields (`useUserSelection`). */
  selectionMade: string;
  selectionFields: string;
  canEdit: boolean;
  /** Whether the sheet shows its body, as `Details` of the menus asks too. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shows the sheet of a relation of the concept. */
  onChoose: (object: ModelObject) => void;
  /** The button that folds and expands the sheet, which takes the focus when an action opens it. */
  toggleRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const bodyId = useId();
  const sheet = useRef<HTMLElement>(null);
  // Below 1024 px the sheet covers the bottom, and its head swipes it; beside the view it does not.
  const expanded = useExpanded();
  // Whether the open sheet takes the screen under the bar (#229): the sheet's own, which folding
  // ends, by the button, back, or anything else that closes it, and which a panel beside the view
  // does not have.
  const [fullAsked, setFull] = useState(false);
  // Folded, or a panel beside the view, the sheet forgets full, so that it does not come back
  // unasked when it opens again or the screen narrows (React's reset of a state while rendering).
  if (fullAsked && (!open || expanded)) {
    setFull(false);
  }
  const full = open && fullAsked && !expanded;
  const swipe = useSheetSwipe({
    enabled: !expanded,
    open,
    full,
    sheet,
    onOpenChange,
    onFullChange: setFull,
  });
  const { view } = content;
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
    body = (
      <ConceptDetails
        key={concept.id}
        modelId={modelId}
        conceptId={concept.id}
        canEdit={canEdit}
        onChoose={onChoose}
        onOpenView={(viewId) => {
          navigate({ screen: 'workbench', modelId, viewId });
        }}
      />
    );
  } else if (component !== undefined) {
    const type =
      object?.drawing.legend === undefined ? component.eClass : ('DiagramModelLegend' as const);
    icon = type;
    title = component.text.trim() === '' ? defaultName(component.eClass) : component.text;
    body = (
      <ComponentDetails
        key={component.id}
        modelId={modelId}
        viewId={textOf(view, 'id')}
        componentId={component.id}
        canEdit={canEdit}
        onOpenView={(viewId) => {
          navigate({ screen: 'workbench', modelId, viewId });
        }}
      />
    );
  } else {
    icon = textOf(view, 'eClass');
    title = textOf(view, 'name') || defaultName(textOf(view, 'eClass'));
    body = <ViewDetails modelId={modelId} viewId={textOf(view, 'id')} canEdit={canEdit} />;
  }
  // The selected components of the view, whose style the Style tab shows: the same list while the
  // selection and the scene stay, so that a render of the view, as during a pan, reads nothing again.
  const components = useMemo(
    () =>
      selection.filter(
        (id) =>
          scene.objects.some((object) => object.id === id) ||
          scene.connections.some((each) => each.id === id),
      ),
    [selection, scene],
  );
  const styled = onTabChange !== undefined && components.length > 0;
  const shown = styled ? tab : 'details';
  if (shown === 'style' && components.length > 1) {
    title = t('touch.details.selection', { count: components.length });
  }

  return (
    <aside
      ref={sheet}
      className={cls(
        'sheet',
        open ? 'sheetOpen' : undefined,
        full ? 'sheetFull' : undefined,
        swipe.swiping ? 'sheetSwiping' : undefined,
      )}
      aria-label={t('touch.details.label')}
      data-height={full ? 'full' : open ? 'expanded' : 'folded'}
    >
      <div
        className={cls('sheetHead')}
        onPointerDown={swipe.onPointerDown}
        onPointerMove={swipe.onPointerMove}
        onPointerUp={swipe.onPointerUp}
        onPointerCancel={swipe.onPointerCancel}
      >
        <span className={cls('sheetGrip')} aria-hidden="true" />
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
      {/* A swipe from folded shows the body as the finger drags the sheet up. */}
      <div id={bodyId} className={cls('sheetBody')} hidden={!open && !swipe.swiping}>
        {styled ? (
          <div className={cls('segments', 'sheetTabs')} role="group" aria-label={title}>
            {(['details', 'style'] as const).map((each) => (
              <button
                key={each}
                type="button"
                className={cls('segment')}
                aria-pressed={shown === each}
                onClick={() => {
                  onTabChange(each);
                }}
              >
                {each === 'details' ? t('touch.edit.details') : t('touch.edit.style')}
              </button>
            ))}
          </div>
        ) : null}
        <Place at={`${tab} ${selectionMade}`}>
          {shown === 'style' ? (
            <KeptContent unanswered={unanswered}>
              <StyleDetails
                key={selectionFields}
                modelId={modelId}
                content={content}
                ids={components}
              />
            </KeptContent>
          ) : (
            body
          )}
        </Place>
      </div>
    </aside>
  );
}
