// A menu that opens below its button, as the drop-down arrow of Archi's choosers: the classic
// shell's colour, font, and image choosers, and the Specializations Manager that both shells show.

import { useRef, useState } from 'react';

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
  const [at, setAt] = useState<{ x: number; y: number } | undefined>(undefined);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.menuButton}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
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
