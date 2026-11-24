// The palette of a view, as Archi's ArchimateDiagramEditorPalette builds it
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/
// ArchimateDiagramEditorPalette.java, AbstractPaletteRoot.java, PaletteKeyHandler.java):
// - the tools: the selection tool, the marquee tool, and the Format Painter, empty or primed
//   (FormatPainterToolEntry; a double click clears it);
// - Relations: the Magic Connector, the relationships in Archi's order that the viewpoint allows,
//   and the Junction;
// - View: Note, Group, the Legend (with the legends), and the Connection, a plain connection;
// - Specializations: the model's specializations, of the elements the viewpoint allows and then of
//   the relationships, each by name (ArchimateModelUtils.sortProfiles);
// - the layers in Archi's order: Other, Strategy, Business, Application, Technology, Physical,
//   Motivation, and Implementation and Migration, each limited to the view's viewpoint
//   (VIEWPOINTS_HIDE_PALETTE_ELEMENTS, on by default), a group left out when it is empty.
// A tool chosen stays until an object or a connection is placed; with Shift, or a double click,
// it stays on (Archi's help view_palette_creation_tools; PROPERTY_UNLOAD_WHEN_FINISHED).

import {
  compareLabels,
  defaultName,
  ELEMENT_CATEGORIES,
  getViewpoint,
  isAllowedConcept,
  isElementType,
  isRelationshipType,
  PLAIN_CONNECTION,
  RELATIONSHIP_TYPES,
  type ConceptType,
  type ConnectionType,
  type ElementCategoryId,
} from '@webarchi/core';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import { MenuIcon } from '../../icons.tsx';
import { profileIcon, type MenuProfile } from '../tree/treeMenu.ts';
import { setPainterSource, usePainterSource } from '../../views/formatPainter.ts';
import styles from './Palette.module.css';

/** A tool of the palette: a selection tool, or what a creation tool creates. */
export type PaletteTool =
  | { readonly kind: 'select' }
  | { readonly kind: 'marquee' }
  | {
      /** The Format Painter (FormatPainterTool). */
      readonly kind: 'formatPainter';
    }
  | {
      readonly kind: 'object';
      readonly eClass: 'DiagramModelGroup' | 'DiagramModelNote';
      /** A note that is a legend (the Legend of the View group). */
      readonly legend?: boolean;
    }
  | {
      readonly kind: 'element';
      readonly elementType: string;
      readonly profile?: { readonly id: string; readonly name: string };
    }
  | {
      /** The Magic Connector (MagicConnectionCreationTool). */
      readonly kind: 'magic';
    }
  | {
      /** A relationship of a type, or a plain connection (ExtConnectionCreationToolEntry). */
      readonly kind: 'connection';
      readonly connectionType: ConnectionType;
      readonly profile?: { readonly id: string; readonly name: string };
    };

export const SELECT_TOOL: PaletteTool = { kind: 'select' };

/** A key that names a tool, for the one in hand. */
export function toolKey(tool: PaletteTool): string {
  switch (tool.kind) {
    case 'select':
    case 'marquee':
    case 'magic':
    case 'formatPainter':
      return tool.kind;
    case 'object':
      return tool.legend === true ? 'object:DiagramModelLegend' : `object:${tool.eClass}`;
    case 'element':
      return `element:${tool.elementType}${tool.profile === undefined ? '' : `:${tool.profile.id}`}`;
    case 'connection':
      return `connection:${tool.connectionType}${tool.profile === undefined ? '' : `:${tool.profile.id}`}`;
  }
}

export interface PaletteEntry {
  readonly tool: PaletteTool;
  readonly label: string;
  /** The class whose icon the entry shows. */
  readonly icon: string;
  /** What the entry does, beside its label in its tooltip, as Archi's palette describes it. */
  readonly description?: string;
}

export interface PaletteGroup {
  readonly id: string;
  readonly label: string;
  readonly entries: readonly PaletteEntry[];
}

/** The layers of the palette, in Archi's order (createArchimateElementGroups), with their titles. */
const LAYERS = [
  'other',
  'strategy',
  'business',
  'application',
  'technology',
  'physical',
  'motivation',
  'implementationMigration',
] as const satisfies readonly ElementCategoryId[];

const LAYER_TITLES = {
  other: 'views.palette.other',
  strategy: 'views.palette.strategy',
  business: 'views.palette.business',
  application: 'views.palette.application',
  technology: 'views.palette.technology',
  physical: 'views.palette.physical',
  motivation: 'views.palette.motivation',
  implementationMigration: 'views.palette.implementationMigration',
} as const;

const CLASSES: ReadonlyMap<ElementCategoryId, readonly string[]> = new Map(
  ELEMENT_CATEGORIES.map((category) => [category.id, category.elementTypes]),
);

/** Specializations by name, as ArchimateModelUtils.sortProfiles sorts them with a Collator. */
const byName = (profiles: readonly MenuProfile[]): MenuProfile[] =>
  [...profiles].sort((a, b) => compareLabels(a.name, b.name));

/** The groups of the palette for a view with the viewpoint, and the model's specializations. */
export function paletteGroups(
  viewpoint: string | undefined,
  profiles: readonly MenuProfile[],
  t: TFunction,
  /** The Format Painter's source, if it holds one: whether it is a connection. */
  painter?: { readonly connection: boolean },
): PaletteGroup[] {
  const definition = getViewpoint(viewpoint);
  const allowed = (type: string) => isAllowedConcept(definition, type as ConceptType);
  const element = (elementType: string): PaletteEntry => ({
    tool: { kind: 'element', elementType },
    label: defaultName(elementType),
    icon: elementType,
  });
  const groups: PaletteGroup[] = [
    {
      id: 'tools',
      label: t('views.palette.tools'),
      entries: [
        { tool: { kind: 'select' }, label: t('views.selectionTool'), icon: 'tool:select' },
        { tool: { kind: 'marquee' }, label: t('views.marqueeTool'), icon: 'tool:marquee' },
        painter === undefined
          ? {
              tool: { kind: 'formatPainter' },
              label: t('views.palette.formatPainterEmpty'),
              icon: 'FormatPainterEmpty',
              description: t('views.palette.formatPainterTakes'),
            }
          : {
              tool: { kind: 'formatPainter' },
              label: t('views.palette.formatPainterPrimed'),
              icon: 'FormatPainter',
              description: `${t(
                painter.connection
                  ? 'views.palette.formatPainterPastesConnection'
                  : 'views.palette.formatPainterPastesElement',
              )}
${t('views.palette.formatPainterClear')}`,
            },
      ],
    },
    {
      id: 'relations',
      label: t('views.palette.relations'),
      entries: [
        // Not hidden by the viewpoint: its menus are.
        {
          tool: { kind: 'magic' },
          label: t('views.palette.magicConnector'),
          icon: 'MagicConnector',
        },
        ...RELATIONSHIP_TYPES.filter(allowed).map((connectionType): PaletteEntry => ({
          tool: { kind: 'connection', connectionType },
          label: defaultName(connectionType),
          icon: connectionType,
        })),
        ...(CLASSES.get('connector') ?? []).filter(allowed).map(element),
      ],
    },
    {
      id: 'view',
      label: t('views.palette.view'),
      entries: [
        {
          tool: { kind: 'object', eClass: 'DiagramModelNote' },
          label: defaultName('DiagramModelNote'),
          icon: 'DiagramModelNote',
          description: t('views.palette.noteDescription'),
        },
        {
          tool: { kind: 'object', eClass: 'DiagramModelGroup' },
          label: defaultName('DiagramModelGroup'),
          icon: 'DiagramModelGroup',
          description: t('views.palette.groupDescription'),
        },
        {
          tool: { kind: 'object', eClass: 'DiagramModelNote', legend: true },
          label: t('views.palette.legend'),
          icon: 'DiagramModelLegend',
          description: t('views.palette.legendDescription'),
        },
        {
          tool: { kind: 'connection', connectionType: PLAIN_CONNECTION },
          label: defaultName(PLAIN_CONNECTION),
          icon: PLAIN_CONNECTION,
        },
      ],
    },
    {
      id: 'specializations',
      label: t('views.palette.specializations'),
      entries: [
        ...byName(
          // Every element type, Junction included, that the viewpoint allows.
          profiles.filter(
            (profile) => isElementType(profile.conceptType) && allowed(profile.conceptType),
          ),
        ).map((profile): PaletteEntry => ({
          tool: {
            kind: 'element',
            elementType: profile.conceptType,
            profile: { id: profile.id, name: profile.name },
          },
          label: profile.name,
          icon: profileIcon(profile),
          description: defaultName(profile.conceptType),
        })),
        // Archi does not hide the specializations of relationships by the viewpoint.
        ...byName(profiles.filter((profile) => isRelationshipType(profile.conceptType))).map(
          (profile): PaletteEntry => ({
            tool: {
              kind: 'connection',
              connectionType: profile.conceptType as ConnectionType,
              profile: { id: profile.id, name: profile.name },
            },
            label: profile.name,
            icon: profile.conceptType,
          }),
        ),
      ],
    },
    ...LAYERS.map((layer) => ({
      id: layer,
      label: t(LAYER_TITLES[layer]),
      entries: (CLASSES.get(layer) ?? []).filter(allowed).map(element),
    })),
  ];
  return groups.filter((group) => group.entries.length > 0);
}

/** The icon of a tool entry: a class icon, or the drawn symbol of a selection tool. */
function EntryIcon({ icon }: { icon: string }) {
  if (icon === 'tool:select') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3 2 L3 13 L6 10 L8.5 14 L10.5 13 L8 9 L12 9 Z" fill="currentColor" />
      </svg>
    );
  }
  if (icon === 'tool:marquee') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <rect
          x="2.5"
          y="2.5"
          width="11"
          height="11"
          fill="none"
          stroke="currentColor"
          strokeDasharray="2 1.5"
        />
      </svg>
    );
  }
  return <MenuIcon icon={icon} />;
}

export function Palette({
  viewpoint,
  profiles,
  active,
  onChoose,
}: {
  readonly viewpoint: string | undefined;
  readonly profiles: readonly MenuProfile[];
  readonly active: PaletteTool;
  /** Called with the chosen tool, and whether it stays on after an object is placed. */
  readonly onChoose: (tool: PaletteTool, keep: boolean) => void;
}) {
  const { t } = useTranslation();
  const activeKey = toolKey(active);
  const painter = usePainterSource();
  return (
    <aside className={styles.palette} aria-label={t('views.palette.title')}>
      {paletteGroups(
        viewpoint,
        profiles,
        t,
        painter === undefined
          ? undefined
          : {
              connection:
                painter.kind.eClass === 'DiagramModelArchimateConnection' ||
                painter.kind.eClass === 'DiagramModelConnection',
            },
      ).map((group) => (
        <div key={group.id} className={styles.group} role="group" aria-label={group.label}>
          <div className={styles.groupLabel}>{group.label}</div>
          <div className={styles.entries}>
            {group.entries.map((entry) => {
              const key = toolKey(entry.tool);
              return (
                <button
                  key={key}
                  type="button"
                  className={styles.entry}
                  title={
                    entry.description === undefined
                      ? entry.label
                      : `${entry.label}
${entry.description}`
                  }
                  aria-label={entry.label}
                  aria-pressed={key === activeKey}
                  onClick={(event) => {
                    onChoose(entry.tool, event.shiftKey);
                  }}
                  onDoubleClick={() => {
                    // A double click on the Format Painter clears it.
                    if (entry.tool.kind === 'formatPainter') {
                      setPainterSource(undefined);
                      onChoose(entry.tool, false);
                    } else {
                      onChoose(entry.tool, true);
                    }
                  }}
                >
                  <EntryIcon icon={entry.icon} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </aside>
  );
}
