// The stacks that run behind the reverse proxy on a host (ADR-0018): production (issue #137) and the
// demo beside it (issue #286). They are built alike (the demo's compose file is production's with
// other names, ports, subnets and profile; scripts/lib/demo-stack.test.mjs), and each has a Compose
// project, a published port, subnets, a CA, and .cache/<stack>-* files of its own, so that both run
// on one host, each from a checkout of its own: neither takes a lock there, and one checkout would
// let both sync .cache/healthydata and build from its working tree at once. What the scripts need
// to tell them apart beyond their compose files is here: how the messages name a stack, its
// section in docs/testing.md, its package scripts, and the variable of its compose file that takes
// its public name (WEB_NAME of .cache/<stack>-settings).

export const HOSTED_STACKS = Object.freeze({
  production: Object.freeze({
    label: 'the production stack',
    section: 'Production stack',
    script: 'stack:prod',
    webNameVariable: 'WEBARCHI_PRODUCTION_WEB_NAME',
  }),
  demo: Object.freeze({
    label: 'the demo stack',
    section: 'Demo stack',
    script: 'stack:demo',
    webNameVariable: 'WEBARCHI_DEMO_WEB_NAME',
  }),
});

/**
 * Whether a stack runs behind the reverse proxy on a host: production or the demo.
 * @param {string} stackName
 * @returns {stackName is keyof typeof HOSTED_STACKS}
 */
export function isHostedStack(stackName) {
  return Object.hasOwn(HOSTED_STACKS, stackName);
}

/**
 * What the scripts know of a hosted stack; refuses any other.
 * @param {string} stackName
 */
export function hostedStack(stackName) {
  if (!isHostedStack(stackName)) {
    throw new Error(`"${stackName}" is no stack behind the reverse proxy on a host`);
  }
  return HOSTED_STACKS[stackName];
}
