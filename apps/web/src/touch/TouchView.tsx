// A view in the touch shell: the scene of `useViewScene`, as the classic shell draws it, on the
// whole stage, with the engine's touch gestures (touch-shell-plan §2.9): two fingers pinch and
// move the view, a finger moves it from anywhere, and a tap selects what lies under it. The mouse
// keeps its wheel and its drag of the background. In T2 the view is read only; its edits follow
// from T3 on. `⤢` fits the view to the screen, as it opens.
//
// The details sheet beside it reads what is selected (`DetailsSheet.tsx`).

import { AppApiError } from '@webarchi/app-api-client';
import { mountDiagram, type Diagram } from '@webarchi/diagram';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../editing/EditingContext.tsx';
import { navigate } from '../routing.ts';

import { timed, useViewScene } from '../views/viewScene.ts';
import { DetailsSheet } from './DetailsSheet.tsx';
import styles from './Touch.module.css';

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => b[index] === id);

export function TouchView({
  modelId,
  viewId,
  selection,
  onSelect,
}: {
  modelId: string;
  viewId: string;
  /** The components selected in the view. */
  selection: readonly string[];
  onSelect: (selection: readonly string[]) => void;
}) {
  const { t } = useTranslation();
  const { content, concepts, scene } = useViewScene(modelId, viewId);
  const host = useRef<HTMLDivElement>(null);
  const diagram = useRef<Diagram | undefined>(undefined);
  const select = useRef(onSelect);
  select.current = onSelect;
  /** The selection that the last tap gave, which shows where the user tapped. */
  const tapped = useRef<readonly string[] | undefined>(undefined);

  // The engine draws the first scene and fits it to the screen; a later read updates it in place,
  // with the viewport and the selection kept.
  useEffect(() => {
    const element = host.current;
    if (scene === undefined || element === null) {
      return;
    }
    const current = diagram.current;
    if (current !== undefined) {
      current.update(scene);
      return;
    }
    const mounted = timed('webarchi:draw', () =>
      mountDiagram(element, scene, {
        readOnly: true,
        onSelect: (target) => {
          const next = target === undefined ? [] : [target.id];
          tapped.current = next;
          select.current(next);
        },
        touch: { pinch: true, largeTargets: true, panOnDrag: true },
      }),
    );
    diagram.current = mounted;
    mounted.fit();
  }, [scene]);
  useEffect(
    () => () => {
      diagram.current?.destroy();
      diagram.current = undefined;
    },
    [],
  );
  // The selection shows: from a tap, where the user tapped, or from a switch of the shell, which
  // also brings it in view.
  useEffect(() => {
    const current = diagram.current;
    if (current === undefined || sameIds(current.selection().ids, selection)) {
      return;
    }
    current.select(selection);
    const first = selection[0];
    if (first !== undefined && selection !== tapped.current) {
      current.reveal(first);
    }
  }, [selection, scene]);

  // A view that left the model, as another user's deletion that the event stream told of, is
  // left with a message, and the picker opens, as the classic shell closes its tab.
  const editing = useEditing();
  const gone = content.error instanceof AppApiError && content.error.status === 404;
  useEffect(() => {
    if (gone) {
      editing.notice(t('touch.view.gone'));
      navigate({ screen: 'workbench', modelId });
    }
    // Once, when the read says so; the notice and the route need nothing else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  const name = typeof content.data?.view.name === 'string' ? content.data.view.name : '';
  return (
    <>
      <section className={styles.canvasArea} aria-label={t('touch.view.label', { name })}>
        <div ref={host} className={styles.canvas} data-view={viewId} />
        {content.isError ? (
          <p role="alert" className={styles.stageMessage}>
            {t('touch.view.failed', { message: content.error.message })}
          </p>
        ) : scene === undefined ? (
          <p role="status" className={styles.stageMessage}>
            {t('touch.view.loading')}
          </p>
        ) : null}
        <button
          type="button"
          className={styles.fit}
          aria-label={t('touch.view.fit')}
          onClick={() => {
            diagram.current?.fit();
          }}
        >
          <span aria-hidden="true">⤢</span>
        </button>
      </section>
      {scene === undefined || content.data === undefined ? null : (
        <DetailsSheet
          modelId={modelId}
          view={content.data.view}
          scene={scene}
          concepts={concepts}
          selection={selection}
        />
      )}
    </>
  );
}
