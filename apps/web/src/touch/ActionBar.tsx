// The action bar of the selection in the touch shell (touch-shell-plan §2.2 and §2.5): the first
// actions of the selection's menu and `⋯`, which shows all of them. On a phone it is docked at the
// bottom, in reach of the thumb; on wider screens it floats below the selection, or above it when
// there is no room below, and stays on the screen.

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
  onAction: (id: string) => void;
  /** Shows the whole menu, at a point of the window; without it, the menu holds nothing. */
  onMore: ((client: { x: number; y: number }) => void) | undefined;
  /** Where the selection is on the stage, in pixels; on wider screens the bar floats there. */
  selection: ScreenBounds | undefined;
  /** The size of the stage, in pixels. */
  stage: { readonly width: number; readonly height: number };
  compact: boolean;
}) {
  const { t } = useTranslation();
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
          return {
            left: Math.max(GAP, Math.min(centre, stage.width - GAP)),
            top: Math.min(top, stage.height - GAP - HEIGHT),
          };
        })();
  return (
    <div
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
          onClick={() => {
            onAction(action.id);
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
