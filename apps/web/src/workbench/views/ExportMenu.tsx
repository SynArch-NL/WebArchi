// The export menu of a view's toolbar: the view as an image, as Archi's "Export View As Image…"
// offers it, as SVG or as PNG at a scale. The menu closes on Escape and on a click outside it.

import type { Scene } from '@webarchi/notation';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { exportPng, exportSvg, PNG_SCALES } from '../../views/exportView.ts';
import styles from './ViewEditor.module.css';

export function ExportMenu({
  scene,
  viewName,
  onFailure,
}: {
  /** The scene to export, read when the user chooses; none while the view is not drawn. */
  scene: () => Scene | undefined;
  viewName: string;
  onFailure: (message: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || container.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const choose = (format: 'svg' | 'png', scale = 1) => {
    setOpen(false);
    const current = scene();
    if (current === undefined) {
      return;
    }
    onFailure(undefined);
    const exported =
      format === 'svg' ? exportSvg(current, viewName) : exportPng(current, viewName, scale);
    exported.catch((error: unknown) => {
      onFailure(error instanceof Error ? error.message : String(error));
    });
  };

  return (
    <div ref={container} className={styles.menuAnchor}>
      <button
        type="button"
        className={styles.fit}
        aria-expanded={open}
        aria-controls={menuId}
        title={t('views.exportTitle')}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {t('views.export')}
      </button>
      {open ? (
        <div id={menuId} role="group" aria-label={t('views.exportTitle')} className={styles.menu}>
          <button
            type="button"
            className={styles.menuItem}
            onClick={() => {
              choose('svg');
            }}
          >
            {t('views.exportSvg')}
          </button>
          {PNG_SCALES.map((scale) => (
            <button
              key={scale}
              type="button"
              className={styles.menuItem}
              onClick={() => {
                choose('png', scale);
              }}
            >
              {t('views.exportPng', { scale: scale * 100 })}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
