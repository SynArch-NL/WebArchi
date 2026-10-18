// Generates the XSDs of the Open Group Exchange Format from the Archi source in archi-master/:
// the module packages/exchange/src/generated/exchange-xsd.ts holds the five schema files of
// Archi's plug-in org.opengroup.archimate.xmlexchange/xsd unchanged, as text, so that the
// isomorphic exchange package validates without reading files (scripts/lib/exchange-xsd.mjs).
//
//   node scripts/generate-exchange-xsd.mjs           write the generated module
//   node scripts/generate-exchange-xsd.mjs --check   fail if it is not current

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import {
  EXCHANGE_XSD_MODULE_PATH,
  readExchangeXsds,
  renderExchangeXsdModule,
} from './lib/exchange-xsd.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';

const check = process.argv.includes('--check');

const schemas = readExchangeXsds(join(REPO_ROOT, 'archi-master'));
const file = join(REPO_ROOT, EXCHANGE_XSD_MODULE_PATH);
const config = (await resolveConfig(file)) ?? {};
const content = await format(renderExchangeXsdModule(schemas), { ...config, filepath: file });

if (check) {
  if (!existsSync(file) || readFileSync(file, 'utf8') !== content) {
    console.error(
      `${EXCHANGE_XSD_MODULE_PATH} is not current with archi-master. Run "pnpm generate:exchange-xsd".`,
    );
    process.exit(1);
  }
  console.log(`Exchange XSDs are current: ${String(schemas.length)} schemas.`);
} else {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log(`Wrote ${EXCHANGE_XSD_MODULE_PATH}: ${String(schemas.length)} schemas.`);
}
