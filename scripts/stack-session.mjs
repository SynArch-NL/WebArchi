// Holds the stack lock while the command of a session runs. Started by scripts/stack-lock.sh alone,
// which has taken the lock: `pnpm stack:session <command> [arguments]`.

import { runSession } from './lib/stack-session.mjs';

runSession(process.argv.slice(2));
