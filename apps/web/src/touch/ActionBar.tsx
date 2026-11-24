// The action bar of the selection in the touch shell (touch-shell-plan §2.2 and §2.5): the first
// actions of the selection's menu and `⋯`, which shows all of them. On a phone it is docked at the
// bottom, in reach of the thumb; on wider screens it floats below the selection, or above it when
// there is no room below, with its middle at the selection's, and stays on the screen whole: its
// own width, as drawn, keeps it from both edges.

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cls } from './classes.ts';
import type { MenuEntry } from './PointMenu.tsx';

/** How far, in pixels, the bar stays from the selection and the edges of the stage. */
const GAP = 12;
/** The height of the bar, in pixels, to place it above the selection. */
const HEIGHT = 52;

export interface ScreenBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function ActionBar({
  label,
  actions,
  onAction,
  onMore,
  selection,
  stage,
  compact,
}: {
  /** What the bar is of, for its accessible name. */
  label: string;
  actions: readonly MenuEntry[];
  /** An action, with the point below its button, where a menu that it opens comes. */
  onAction: (id: string, client: { x: number; y: number }) => void;
  /** Shows the whole menu, at a point of the window; without it, the menu holds nothing. */
  onMore: ((client: { x: number; y: number }) => void) | undefined;
  /** Where the selection is on the stage, in pixels; on wider screens the bar floats there. */
  selection: ScreenBounds | undefined;
  /** The size of the stage, in pixels. */
  stage: { readonly width: number; readonly height: number };
  compact: boolean;
}) {
  const { t } = useTranslation();
  const bar = useRef<HTMLDivElement>(null);
  /** The bar's width as drawn, which keeps a floating bar inside the stage. */
  const [width, setWidth] = useState(0);
  // Measured again whenever what the bar holds changes.
  useLayoutEffect(() => {
    const drawn = bar.current?.offsetWidth ?? 0;
    if (drawn !== width) {
      setWidth(drawn);
    }
  }, [width, actions, onMore, compact]);
  const half = width / 2;
  const place =
    compact || selection === undefined
      ? undefined
      : (() => {
          const below = selection.y + selection.height + GAP;
          const top =
            below + HEIGHT <= stage.height - GAP
              ? below
              : Math.max(GAP, selection.y - GAP - HEIGHT);
          const centre = selection.x + selection.width / 2;
          // The middle of the bar, which is translated by half its width, keeps the whole bar a
          // gap from both edges; a bar wider than the stage keeps its middle in the middle.
          const lowest = GAP + half;
          const highest = stage.width - GAP - half;
          return {
            left: lowest > highest ? stage.width / 2 : Math.max(lowest, Math.min(centre, highest)),
            top: Math.min(top, stage.height - GAP - HEIGHT),
          };
        })();
  return (
    <div
      ref={bar}
      className={cls('actionBar', place === undefined ? 'actionBarDocked' : 'actionBarFloating')}
      role="toolbar"
      aria-label={label}
      style={place}
    >
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className={cls('action')}
          disabled={action.disabled === true}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            onAction(action.id, { x: rect.left, y: rect.bottom });
          }}
        >
          {action.label}
        </button>
      ))}
      {onMore === undefined ? null : (
        <button
          type="button"
          className={cls('action')}
          aria-label={t('touch.edit.more')}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            onMore({ x: rect.left, y: rect.bottom });
          }}
        >
          <span aria-hidden="true">⋯</span>
        </button>
      )}
    </div>
  );
}
