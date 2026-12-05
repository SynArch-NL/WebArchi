// Type-checks the `.mjs` files under scripts/ and tests/integration/ (tsconfig.scripts.json), as the
// last part of `pnpm typecheck`. A file listed in scripts/typecheck-pending.json may still have
// errors; any other file may not, and a listed file without errors must leave the list
// (scripts/lib/typecheck-scripts.mjs). `--list` prints the files that have errors, as the list.

import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import ts from 'typescript';

import { REPO_ROOT } from './lib/healthydata.mjs';
import {
  PENDING_LIST,
  SCRIPTS_TSCONFIG,
  isChecked,
  judgeTypecheck,
} from './lib/typecheck-scripts.mjs';

/** @param {string} file */
const fromRoot = (file) => relative(REPO_ROOT, file).split(sep).join('/');

const parsed = ts.getParsedCommandLineOfConfigFile(
  join(REPO_ROOT, SCRIPTS_TSCONFIG),
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  },
);
if (parsed === undefined || parsed.errors.length > 0) {
  throw new Error(
    `${SCRIPTS_TSCONFIG} cannot be read: ` +
      (parsed?.errors ?? [])
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
        .join('; '),
  );
}
const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
/** @type {{ file: string, line: number, message: string }[]} */
const errors = [];
/** @type {string[]} */
const general = [];
for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
  const message = `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`;
  if (diagnostic.file === undefined) {
    general.push(message);
  } else {
    const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    errors.push({ file: fromRoot(diagnostic.file.fileName), line: line + 1, message });
  }
}

if (process.argv.includes('--list')) {
  const failing = [...new Set(errors.map(({ file }) => file).filter(isChecked))].sort();
  console.log(`${JSON.stringify(failing, null, 2)}`);
} else {
  /** @type {string[]} */
  const pending = JSON.parse(readFileSync(join(REPO_ROOT, PENDING_LIST), 'utf8'));
  const judgement = judgeTypecheck({ files: parsed.fileNames.map(fromRoot), errors, pending });
  for (const problem of [...general, ...judgement.problems]) {
    console.error(problem);
  }
  console.log(judgement.summary);
  if (!judgement.ok || general.length > 0) {
    process.exitCode = 1;
  }
}
