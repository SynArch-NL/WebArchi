// A menu that opens below its button, as the drop-down arrow of Archi's choosers: the classic
// shell's colour, font, and image choosers, and the Specializations Manager that both shells show. Each
// of its entries edits, so it waits, and an open menu closes for good, while what it edits could not be
// read again (`KeptContent.tsx`, #596).

import { useRef, useState } from 'react';

import { useKept } from '../KeptContent.tsx';
import { ContextMenu, type MenuEntry } from './ContextMenu.tsx';
import styles from './MenuButton.module.css';

/** A menu that opens below its button, as the drop-down arrow of Archi's choosers. */
export function MenuButton({
  label,
  entries,
  onChoose,
}: {
  label: string;
  entries: readonly MenuEntry[];
  onChoose: (id: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const kept = useKept();
  const [at, setAt] = useState<{ x: number; y: number } | undefined>(undefined);
  if (kept && at !== undefined) {
    setAt(undefined);
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.menuButton}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
        disabled={kept}
        onClick={() => {
          const box = button.current?.getBoundingClientRect();
          setAt(box === undefined ? { x: 0, y: 0 } : { x: box.left, y: box.bottom });
        }}
      >
        ▾
      </button>
      {at === undefined ? null : (
        <ContextMenu
          label={label}
          entries={entries}
          at={at}
          onChoose={(id) => {
            setAt(undefined);
            onChoose(id);
          }}
          onClose={() => {
            setAt(undefined);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
