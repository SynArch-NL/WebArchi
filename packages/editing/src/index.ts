// The client side of editing a model through the app-api, for any shell: a shell sends
// operations, never triples, and holds no rules of its own (AGENTS.md, ADR-0014).

export * from './connection-changes.ts';
export * from './adds-objects.ts';
export * from './arm.ts';
export * from './changes-relationships.ts';
export * from './command-stack.ts';
export * from './component-in.ts';
export * from './connection-rules.ts';
export * from './copy-paste.ts';
export * from './direct-edit.ts';
export * from './draw-connection.ts';
export * from './magic-connector.ts';
export * from './operations.ts';
export * from './own-versions.ts';
export * from './position.ts';
export * from './property-rows.ts';
export * from './reads-of.ts';
export * from './targets.ts';
export * from './text.ts';
export * from './tree-drop.ts';
export * from './tree-filter.ts';
export * from './validator.ts';
export * from './view-reads.ts';
