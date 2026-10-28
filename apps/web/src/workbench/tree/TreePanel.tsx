// The Models panel: Archi's tree view with its search toggle (TreeModelView's "Search" action)
// above the model tree. While the search bar filters, the filtered tree takes the place of the
// whole tree, which keeps its open folders; when the bar closes, the filter is gone and the item
// selected while filtering is shown in the whole tree, as Archi's SearchWidget.close() does. An item
// that another panel reveals shows in the tree in sight.

import type { SearchNode } from '@webarchi/app-api-client';
import { isFiltering, NO_FILTER, searchParams, type TreeFilter } from '@webarchi/editing';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useWorkbench } from '../WorkbenchContext.tsx';
import { FilteredTree } from './FilteredTree.tsx';
import { ModelTree } from './ModelTree.tsx';
import { TreeClipboardProvider } from './move.tsx';
import { SearchBar } from './SearchBar.tsx';
import styles from './TreePanel.module.css';

/** Archi filters a short time after the last key press (`TIMER_DELAY` of SearchWidget). */
export const TEXT_DELAY_MS = 600;

export function TreePanel() {
  const { t } = useTranslation();
  const { reveal, linked, setLinked } = useWorkbench();
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState<TreeFilter>(NO_FILTER);
  const [text, setText] = useState('');
  const selectedWhileFiltering = useRef<SearchNode | undefined>(undefined);

  useEffect(() => {
    if (filter.text === text) {
      return;
    }
    const timer = setTimeout(() => {
      setText(filter.text);
    }, TEXT_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [filter.text, text]);

  const applied: TreeFilter = { ...filter, text };
  const filtering = searching && isFiltering(applied);

  const close = () => {
    setSearching(false);
    setFilter(NO_FILTER);
    setText('');
    const node = selectedWhileFiltering.current;
    selectedWhileFiltering.current = undefined;
    if (node !== undefined) {
      reveal(node.id, node.path);
    }
  };

  return (
    <TreeClipboardProvider>
      <div className={styles.panel}>
        <div className={styles.toolbar} role="toolbar" aria-label={t('workbench.panels.tree')}>
          <button
            type="button"
            className={styles.tool}
            aria-pressed={linked}
            title={t('workbench.tree.link')}
            onClick={() => {
              setLinked(!linked);
            }}
          >
            <LinkIcon />
            <span className={styles.hidden}>{t('workbench.tree.link')}</span>
          </button>
          <button
            type="button"
            className={styles.tool}
            aria-pressed={searching}
            title={t('workbench.search.toggle')}
            onClick={() => {
              if (searching) {
                close();
              } else {
                setSearching(true);
              }
            }}
          >
            <SearchIcon />
            <span className={styles.hidden}>{t('workbench.search.toggle')}</span>
          </button>
        </div>
        {searching ? (
          <SearchBar
            filter={filter}
            onChange={setFilter}
            onApply={() => {
              setText(filter.text);
            }}
          />
        ) : null}
        <div className={styles.body}>
          <div className={styles.fill} hidden={filtering}>
            <ModelTree hidden={filtering} />
          </div>
          {filtering ? (
            <div className={styles.fill}>
              <FilteredTree
                query={searchParams(applied)}
                onSelect={(node) => {
                  selectedWhileFiltering.current = node;
                }}
              />
            </div>
          ) : null}
        </div>
      </div>
    </TreeClipboardProvider>
  );
}

function LinkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.5 2.5 0 013.5 3.5L10.5 8M9 11.5l-1.2 1.2a2.5 2.5 0 01-3.5-3.5L5.5 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="6.5" cy="6.5" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 10l4.5 4.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
