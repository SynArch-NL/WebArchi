// What the tests of other packages share from the semantic installation: the SHACL validation of
// HealthyData, with the installed shapes (#324). For tests only; production code never imports it.

export {
  assetQuads,
  shortForm,
  toQuads,
  validateQuads,
  validateTriples,
  type Violation,
} from './shacl.ts';
