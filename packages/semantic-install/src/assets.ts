// The semantic assets that every WebArchi installation puts in OneDB (ADR-0003, ADR-0006).

import { readFileSync } from 'node:fs';

import type { DataFactory, Quad } from '@rdfjs/types';
import { DataFactory as N3DataFactory, Parser } from 'n3';

/**
 * The asset files in installation order, relative to `assets/`, with the shapes last. Those under
 * `generated/` come from `pnpm generate:metamodel`; the access vocabulary and its shapes
 * (ADR-0016) are written by hand, as nothing of them derives from Archi.
 */
export const SEMANTIC_ASSETS = [
  'generated/modelling.ttl',
  'generated/archimate.ttl',
  'generated/relationship-rules.ttl',
  'generated/viewpoints.ttl',
  'access.ttl',
  'generated/archimate-shapes.ttl',
  'generated/modelling-shapes.ttl',
  'access-shapes.ttl',
] as const;

export type SemanticAsset = (typeof SEMANTIC_ASSETS)[number];

const ASSET_DIR = new URL('../assets/', import.meta.url);

/** The Turtle source of an asset. */
export function readAsset(asset: SemanticAsset): string {
  return readFileSync(new URL(asset, ASSET_DIR), 'utf8');
}

/**
 * The quads of an asset. Blank nodes get labels that are unique per asset, so that the quads of
 * several assets can be combined.
 */
export function parseAsset(asset: SemanticAsset, factory: DataFactory = N3DataFactory): Quad[] {
  const parser = new Parser({ format: 'text/turtle', factory, blankNodePrefix: `${asset}-` });
  return parser.parse(readAsset(asset));
}
