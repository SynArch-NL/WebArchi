// The compose files of the preview and the smoke stack against production's (#319, #332): equal to
// it with their own names, subnets, and addresses put in (scripts/lib/compose-parity.mjs), but for
// the differences listed here. A change to production's file that the other stacks do not follow
// fails here, and so does a difference that is not listed: it is followed, or listed in the same
// change, where a reviewer sees it. A listed difference that is gone is taken off. At a listed path
// the stack keeps its own value, so production's values there are held by a digest: a change of
// one fails until someone has looked at the stacks and written the new digest. The list is of
// differences on purpose, not of violations: it shrinks where #319 decides that production's
// containers and the others' agree, and a new stand-in of the smoke stack adds to it. The demo's
// file is held to production's by scripts/lib/demo-stack.test.mjs.

import { describe, expect, it } from 'vitest';

import {
  COMPOSE_STACKS,
  differences,
  differencesFromProduction,
  productionDigest,
  valueAt,
} from './compose-parity.mjs';

/**
 * The paths at which each stack's file differs from production's, as Compose reads them: a key
 * that one of the two lacks, a service or a volume included, is one path. The preview has its
 * certificate from Let's Encrypt (web-acme) and publishes its ports for a look from the machine;
 * the smoke stack has the mail and sign-in stand-ins, a site that may show its web in a frame,
 * short certificates, and no restarts. What production's containers may do that the others may not
 * is decided in #319.
 * @type {Readonly<Record<keyof typeof COMPOSE_STACKS, readonly string[]>>}
 */
const LISTED = {
  preview: [
    'secrets.desec_token',
    'services.app-api.ports',
    'services.ca.environment.CA_POLICY_ALLOW_CN',
    'services.ca.environment.CA_POLICY_ALLOW_DNS',
    'services.healthydata-api-cert.environment.CERT_SANS',
    'services.healthydata-api.environment.AUTH_CLIENTS',
    'services.healthydata-api.ports',
    'services.semantic-install.environment.WEBARCHI_INSTALL_PROFILE',
    'services.smoke-cert',
    'services.web-acme',
    'services.web-cert',
    'services.web.depends_on.web-acme',
    'services.web.depends_on.web-cert',
    'services.web.environment.WEBARCHI_WEB_HSTS_MAX_AGE',
    'services.web.environment.WEBARCHI_WEB_TRUSTED_PROXY',
    'services.web.ports',
    'volumes.smoke_certs',
    'volumes.web_acme_state',
  ],
  smoke: [
    'networks.net-mail',
    'networks.net-sso',
    'secrets.mail_graph_client_secret',
    'secrets.oidc_client_secret',
    'secrets.smtp_password',
    'services.app-api-cert.environment.CERT_DURATION',
    'services.app-api.depends_on.mailpit',
    'services.app-api.depends_on.oidc-mock',
    'services.app-api.environment.WEBARCHI_ALLOW_NOT_SECRET_KEYS',
    'services.app-api.environment.WEBARCHI_BOOTSTRAP_ADMIN_EMAIL',
    'services.app-api.environment.WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE',
    'services.app-api.environment.WEBARCHI_MAIL_FROM',
    'services.app-api.environment.WEBARCHI_MAIL_GRAPH_CLIENT_ID',
    'services.app-api.environment.WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE',
    'services.app-api.environment.WEBARCHI_MAIL_GRAPH_TENANT_ID',
    'services.app-api.environment.WEBARCHI_OIDC_ALLOW_HTTP',
    'services.app-api.environment.WEBARCHI_OIDC_CLIENT_ID',
    'services.app-api.environment.WEBARCHI_OIDC_CLIENT_SECRET_FILE',
    'services.app-api.environment.WEBARCHI_OIDC_DISCOVERY_URL',
    'services.app-api.environment.WEBARCHI_OIDC_ISSUER',
    'services.app-api.environment.WEBARCHI_OIDC_NAME',
    'services.app-api.environment.WEBARCHI_OIDC_PROVISION',
    'services.app-api.environment.WEBARCHI_PUBLIC_WEB_URL',
    'services.app-api.environment.WEBARCHI_SMTP_ALLOW_PLAINTEXT',
    'services.app-api.environment.WEBARCHI_SMTP_PASSWORD_FILE',
    'services.app-api.environment.WEBARCHI_SMTP_URL',
    'services.app-api.environment.WEBARCHI_SMTP_USER',
    'services.app-api.networks',
    'services.app-api.ports',
    'services.app-api.restart',
    'services.app-api.secrets',
    'services.ca.environment.CA_POLICY_ALLOW_CN',
    'services.ca.environment.CA_POLICY_ALLOW_DNS',
    'services.ca.restart',
    'services.healthydata-api-cert.environment.CERT_DURATION',
    'services.healthydata-api-cert.environment.CERT_SANS',
    'services.healthydata-api.environment.AUTH_CLIENTS',
    'services.healthydata-api.ports',
    'services.healthydata-api.restart',
    'services.healthydata-db-cert.environment.CERT_DURATION',
    'services.healthydata-postgres-cert.environment.CERT_DURATION',
    'services.healthydata-postgres.restart',
    'services.healthydata-schema-cert.environment.CERT_DURATION',
    'services.mailpit',
    'services.oidc-mock',
    'services.semantic-install-cert.environment.CERT_DURATION',
    'services.semantic-install.environment.WEBARCHI_INSTALL_PROFILE',
    'services.smoke-cert',
    'services.web-cert.environment.CERT_DURATION',
    'services.web.environment.WEBARCHI_WEB_FRAME_ANCESTORS',
    'services.web.environment.WEBARCHI_WEB_HSTS_HOST',
    'services.web.environment.WEBARCHI_WEB_HSTS_MAX_AGE',
    'services.web.environment.WEBARCHI_WEB_TRUSTED_PROXY',
    'services.web.ports',
    'services.web.restart',
    'volumes.smoke_certs',
    'x-cert-env.CERT_DURATION',
  ],
};

/**
 * Production's values at each stack's listed paths, as their digest (`productionDigest`). When it
 * changes, see whether the stack follows production's new value or still differs on purpose, and
 * write the new digest here.
 * @type {Readonly<Record<keyof typeof COMPOSE_STACKS, string>>}
 */
const PRODUCTION_AT_LISTED = {
  preview: '7977570d05deb164',
  smoke: 'a78427166fdbfd7e',
};

describe('the compose files of the preview and the smoke stack', () => {
  it('compare by the paths of their keys, a missing key with all below it as one path', () => {
    expect(
      differences(
        { services: { web: { ports: ['1:1'], restart: 'no' }, ca: { image: 'x' } } },
        { services: { web: { ports: ['2:2'], restart: 'no', user: 'root' } }, volumes: {} },
      ),
    ).toEqual(['services.web.ports', 'services.web.user', 'services.ca', 'volumes']);
  });

  it('read a value at a path of keys, and none where a key is missing', () => {
    const value = { services: { web: { environment: { A: '1' } } } };
    expect(valueAt(value, 'services.web.environment.A')).toBe('1');
    expect(valueAt(value, 'services.web.ports')).toBeUndefined();
    expect(valueAt(value, 'services.web.environment.A.B')).toBeUndefined();
  });

  for (const [stack, definition] of Object.entries(COMPOSE_STACKS)) {
    const name = /** @type {keyof typeof COMPOSE_STACKS} */ (stack);
    it(`differ from production's in the ${stack} stack only as listed`, () => {
      expect(differencesFromProduction(definition)).toEqual(LISTED[name]);
    });

    it(`hold production's values at the ${stack} stack's listed paths, so that a change there is looked at`, () => {
      expect(productionDigest(LISTED[name])).toBe(PRODUCTION_AT_LISTED[name]);
    });
  }
});
