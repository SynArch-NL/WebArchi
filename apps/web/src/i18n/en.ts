// The English texts of the web app (decision G, proposed: English with an i18n structure). Every
// visible text is here; components look texts up by key, so another language is a catalogue of
// its own, not a rebuild.

export const en = {
  app: {
    title: 'WebArchi',
    tagline: 'ArchiMate modelling in the browser',
  },
  library: {
    heading: 'Models',
    intro:
      'The models stored in this installation. Open one to browse it, or import an .archimate file as a new model.',
    loading: 'Reading the models…',
    empty: 'No models are stored yet. Import an .archimate file to begin.',
    failed: 'The models could not be read: {{message}}',
    columns: {
      name: 'Name',
      source: 'Imported from',
      importedAt: 'Imported',
      actions: 'Actions',
    },
    noSource: 'Installed',
    open: 'Open',
    openModel: 'Open {{name}}',
    export: 'Export',
    exportModel: 'Export {{name}} as an .archimate file',
    import: 'Import .archimate file…',
    importing: 'Importing {{fileName}}…',
    importFailed: 'The import of {{fileName}} failed: {{message}}',
    importIssues: 'Problems in the file',
  },
  workbench: {
    allModels: 'All models',
    loading: 'Opening the model…',
    failed: 'The model could not be opened: {{message}}',
    resetLayout: 'Reset layout',
    panels: {
      tree: 'Models',
      properties: 'Properties',
      outline: 'Outline',
      hints: 'Hints',
      welcome: 'Views',
    },
    welcome: 'Open a view from the model tree to see it here.',
    nothingSelected: 'Select something in the model tree.',
    outlineEmpty: 'The outline shows the view in the editor area.',
    followsLater: 'This panel follows in a later workset of iteration 7.',
    tree: {
      label: 'Model tree',
      loading: 'Reading…',
      failed: 'could not be read: {{message}}',
    },
    search: {
      toggle: 'Search',
      field: 'Filter',
      fieldLabel: 'Filter the model tree',
      options: 'Filter options',
      name: 'Name',
      documentation: 'Documentation',
      propertyValues: 'Property Value',
      properties: 'Properties',
      noProperties: 'The model has no properties.',
      specializations: 'Specializations',
      noSpecializations: 'The model has no specializations.',
      menus: {
        strategy: 'Strategy',
        business: 'Business',
        application: 'Application',
        technologyPhysical: 'Technology & Physical',
        motivation: 'Motivation',
        implementationMigration: 'Implementation & Migration',
        other: 'Other',
        relations: 'Relations',
      },
      views: 'Views',
      allFolders: 'Show All Folders',
      matchCase: 'Match Case',
      regex: 'Match Regular Expression',
      reset: 'Reset Filters',
      searching: 'Searching…',
      failed: 'The search failed: {{message}}',
      none: 'Nothing matches the filter.',
      limited: 'The first {{shown}} of {{total}} matches are shown.',
    },
  },
  status: {
    heading: 'System status',
  },
} as const;

/** The shape of a catalogue: every language has the same keys. */
type Catalogue<T> = { readonly [K in keyof T]: T[K] extends string ? string : Catalogue<T[K]> };
export type Texts = Catalogue<typeof en>;
