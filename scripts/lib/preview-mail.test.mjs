import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { composeBlock, composeService, composeValue } from './compose-text.mjs';
import {
  PREVIEW_MAIL_VARIABLES,
  mailCredentialsFile,
  parseMailCredentials,
  previewMailEnv,
} from './preview-mail.mjs';

describe("the production stack's mail credentials (issue #137)", () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-mail-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const env = (required = true) =>
    previewMailEnv({
      cacheDir: dir,
      webName: 'webarchi.example.org',
      required,
      stackName: 'production',
    });

  it('reads a file of its own, and names the production stack when it is missing', () => {
    expect(mailCredentialsFile(dir, 'production')).toBe(join(dir, 'production-mail-credentials'));
    expect(() => env()).toThrow(/the production stack needs .* "Production stack"/);
    // The preview's file does not count for production.
    writeFileSync(mailCredentialsFile(dir), 'ADMIN_EMAIL=admin@example.org\n');
    chmodSync(mailCredentialsFile(dir), 0o600);
    expect(() => env()).toThrow(/production-mail-credentials is missing/);
  });

  it('names the public name on 443 in the mail by default', () => {
    writeFileSync(
      mailCredentialsFile(dir, 'production'),
      'ADMIN_EMAIL=admin@example.org\nSMTP_URL=smtps://relay.example.org:465\nMAIL_FROM=webarchi@example.org\n',
    );
    chmodSync(mailCredentialsFile(dir, 'production'), 0o600);
    expect(env().WEBARCHI_PUBLIC_WEB_URL).toBe('https://webarchi.example.org');
    expect(env().WEBARCHI_BOOTSTRAP_ADMIN_EMAIL).toBe('admin@example.org');
  });
});

describe("the demo stack's mail credentials (issue #286)", () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-mail-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const env = () =>
    previewMailEnv({
      cacheDir: dir,
      webName: 'demo.webarchi.example.org',
      required: true,
      stackName: 'demo',
    });

  it("reads a file of its own, not production's, and names the demo when it is missing", () => {
    expect(mailCredentialsFile(dir, 'demo')).toBe(join(dir, 'demo-mail-credentials'));
    writeFileSync(mailCredentialsFile(dir, 'production'), 'ADMIN_EMAIL=admin@example.org\n');
    chmodSync(mailCredentialsFile(dir, 'production'), 0o600);
    expect(() => env()).toThrow(
      /demo-mail-credentials is missing.*the demo stack needs .* "Demo stack"/,
    );
  });

  it('sends through Microsoft Graph, and names its public name on 443 by default', () => {
    writeFileSync(
      mailCredentialsFile(dir, 'demo'),
      [
        'ADMIN_EMAIL=Admin@example.org',
        'GRAPH_TENANT_ID=00000000-0000-0000-0000-000000000001',
        'GRAPH_CLIENT_ID=00000000-0000-0000-0000-000000000002',
        'GRAPH_CLIENT_SECRET=not-a-real-secret',
        'MAIL_FROM=WebArchi demo <webarchi@example.org>',
        '',
      ].join('\n'),
    );
    chmodSync(mailCredentialsFile(dir, 'demo'), 0o600);
    expect(env()).toMatchObject({
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'admin@example.org',
      WEBARCHI_MAIL_GRAPH_TENANT_ID: '00000000-0000-0000-0000-000000000001',
      WEBARCHI_SMTP_URL: '',
      WEBARCHI_PUBLIC_WEB_URL: 'https://demo.webarchi.example.org',
    });
  });
});

describe("the preview's mail credentials (ADR-0017)", () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-mail-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const write = (text) => {
    writeFileSync(mailCredentialsFile(dir), text);
    chmodSync(mailCredentialsFile(dir), 0o600);
  };
  const env = (required = true) =>
    previewMailEnv({ cacheDir: dir, webName: 'preview.example.org', required });

  it('refuses to start without the file or without the admin address, and says what it needs', () => {
    expect(() => env()).toThrow(/ADMIN_EMAIL=<address>/);
    expect(env(false).WEBARCHI_BOOTSTRAP_ADMIN_EMAIL).toBe('');
    write('SMTP_URL=smtp://relay.example:587\n');
    expect(() => env()).toThrow(/no ADMIN_EMAIL/);
  });

  it('takes the admin address alone: no relay, no mail variables', () => {
    write('# the first admin\nADMIN_EMAIL=Office@Example.org\n');
    expect(env()).toEqual({
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'office@example.org',
      WEBARCHI_SMTP_URL: '',
      WEBARCHI_SMTP_USER: '',
      WEBARCHI_SMTP_PASSWORD: '',
      WEBARCHI_MAIL_GRAPH_TENANT_ID: '',
      WEBARCHI_MAIL_GRAPH_CLIENT_ID: '',
      WEBARCHI_MAIL_GRAPH_CLIENT_SECRET: '',
      WEBARCHI_MAIL_FROM: '',
      WEBARCHI_PUBLIC_WEB_URL: '',
    });
  });

  it('takes a complete relay, with the password as a secret and the web as the address the mail names', () => {
    write(
      'ADMIN_EMAIL=office@example.org\nSMTP_URL=smtp://relay.example:587\nSMTP_USER=webarchi\n' +
        "SMTP_PASSWORD='a relay secret'\nMAIL_FROM=WebArchi <noreply@example.org>\n",
    );
    expect(env()).toEqual({
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'office@example.org',
      WEBARCHI_SMTP_URL: 'smtp://relay.example:587',
      WEBARCHI_SMTP_USER: 'webarchi',
      WEBARCHI_SMTP_PASSWORD: 'a relay secret',
      WEBARCHI_MAIL_GRAPH_TENANT_ID: '',
      WEBARCHI_MAIL_GRAPH_CLIENT_ID: '',
      WEBARCHI_MAIL_GRAPH_CLIENT_SECRET: '',
      WEBARCHI_MAIL_FROM: 'WebArchi <noreply@example.org>',
      WEBARCHI_PUBLIC_WEB_URL: 'https://preview.example.org:5273',
    });
  });

  it('takes Microsoft 365 through Microsoft Graph, with the client secret as a secret (decision 9.8)', () => {
    write(
      'ADMIN_EMAIL=info@example.org\nGRAPH_TENANT_ID=72f988bf-86f1-41af-91ab-2d7cd011db47\n' +
        'GRAPH_CLIENT_ID=0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d\nGRAPH_CLIENT_SECRET="a client secret"\n' +
        'MAIL_FROM=webarchi@example.org\n',
    );
    expect(env()).toEqual({
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'info@example.org',
      WEBARCHI_SMTP_URL: '',
      WEBARCHI_SMTP_USER: '',
      WEBARCHI_SMTP_PASSWORD: '',
      WEBARCHI_MAIL_GRAPH_TENANT_ID: '72f988bf-86f1-41af-91ab-2d7cd011db47',
      WEBARCHI_MAIL_GRAPH_CLIENT_ID: '0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d',
      WEBARCHI_MAIL_GRAPH_CLIENT_SECRET: 'a client secret',
      WEBARCHI_MAIL_FROM: 'webarchi@example.org',
      WEBARCHI_PUBLIC_WEB_URL: 'https://preview.example.org:5273',
    });
  });

  it('names the web the mail names: :5273 by default, or the address on 443 once Caddy serves it', () => {
    const graph =
      'ADMIN_EMAIL=a@example.org\nGRAPH_TENANT_ID=contoso.onmicrosoft.com\n' +
      'GRAPH_CLIENT_ID=0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d\nGRAPH_CLIENT_SECRET=s\nMAIL_FROM=w@example.org\n';
    write(graph);
    expect(env().WEBARCHI_PUBLIC_WEB_URL).toBe('https://preview.example.org:5273');
    write(`${graph}PUBLIC_WEB_URL=https://preview.example.org/\n`);
    expect(env().WEBARCHI_PUBLIC_WEB_URL).toBe('https://preview.example.org');
    write(`${graph}PUBLIC_WEB_URL=http://preview.example.org\n`);
    expect(() => env()).toThrow(/PUBLIC_WEB_URL/);
  });

  it('refuses Microsoft Graph incomplete, malformed, or beside a relay', () => {
    const graph =
      'ADMIN_EMAIL=a@example.org\nGRAPH_TENANT_ID=contoso.onmicrosoft.com\n' +
      'GRAPH_CLIENT_ID=0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d\nGRAPH_CLIENT_SECRET=s\nMAIL_FROM=w@example.org\n';
    write(graph);
    expect(env().WEBARCHI_MAIL_GRAPH_TENANT_ID).toBe('contoso.onmicrosoft.com');
    const refused = (text, message) => {
      write(text);
      expect(() => env()).toThrow(message);
    };
    refused(graph.replace('GRAPH_CLIENT_SECRET=s\n', ''), /without GRAPH_CLIENT_SECRET/);
    refused(graph.replace('MAIL_FROM=w@example.org\n', ''), /without MAIL_FROM/);
    refused(graph.replace(/GRAPH_CLIENT_ID=\S+/, 'GRAPH_CLIENT_ID=webarchi'), /GRAPH_CLIENT_ID/);
    refused(
      graph.replace(/GRAPH_TENANT_ID=\S+/, 'GRAPH_TENANT_ID=not a tenant'),
      /GRAPH_TENANT_ID/,
    );
    refused(`${graph}SMTP_URL=smtp://relay.example:587\n`, /keep one transport/);
  });

  it('refuses an incomplete relay, credentials in the URL, and unknown keys', () => {
    const refused = (text, message) => {
      write(text);
      expect(() => env()).toThrow(message);
    };
    refused(
      'ADMIN_EMAIL=a@example.org\nSMTP_URL=smtp://relay.example:587\nSMTP_USER=x\n',
      /only together/,
    );
    refused('ADMIN_EMAIL=a@example.org\nSMTP_URL=smtp://relay.example:587\n', /without MAIL_FROM/);
    refused(
      'ADMIN_EMAIL=a@example.org\nSMTP_URL=smtp://user:pw@relay.example:587\nMAIL_FROM=a@example.org\n',
      /not smtp/,
    );
    refused('ADMIN_EMAIL=a@example.org\nMAIL_FROM=a@example.org\n', /without SMTP_URL/);
    refused('ADMIN_EMAIL=a@example.org\nSMTP_HOST=relay.example\n', /no KEY=VALUE/);
    expect(() => parseMailCredentials('nonsense')).toThrow(/line 1/);
  });

  it("hands every variable to the preview's app-api: the secrets as files, the rest as values", () => {
    const compose = readFileSync(
      new URL('../../infra/docker/docker-compose.preview.yml', import.meta.url),
      'utf8',
    );
    const appApi = composeService(compose, 'app-api') ?? '';
    const secrets = composeBlock(compose, 'secrets:') ?? '';
    const asSecrets = {
      [PREVIEW_MAIL_VARIABLES.smtpPassword]: ['smtp_password', 'WEBARCHI_SMTP_PASSWORD_FILE'],
      [PREVIEW_MAIL_VARIABLES.graphClientSecret]: [
        'mail_graph_client_secret',
        'WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE',
      ],
    };
    for (const name of Object.values(PREVIEW_MAIL_VARIABLES)) {
      const secret = asSecrets[name];
      if (secret === undefined) {
        expect(composeValue(appApi, name), name).toBe(`\${${name}:-}`);
      } else {
        const [file, variable] = secret;
        expect(composeValue(appApi, variable), variable).toBe(`/run/secrets/${file}`);
        expect(appApi, file).toContain(`      - ${file}\n`);
        expect(composeValue(composeBlock(secrets, `  ${file}:`) ?? '', 'environment'), file).toBe(
          name,
        );
      }
    }
  });

  it('refuses a mail file that others may read, and a key given twice (the review of #48)', () => {
    write('ADMIN_EMAIL=a@example.org\n');
    chmodSync(mailCredentialsFile(dir), 0o640);
    expect(() => env()).toThrow(/mode 0640/);
    // A placeholder further down never replaces the secret written before it.
    write(
      'ADMIN_EMAIL=a@example.org\nGRAPH_TENANT_ID=contoso.onmicrosoft.com\n' +
        'GRAPH_CLIENT_ID=0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d\nGRAPH_CLIENT_SECRET=s\n' +
        'MAIL_FROM=w@example.org\nGRAPH_CLIENT_SECRET=<client-secret-value>\n',
    );
    expect(() => env()).toThrow(/line 6 .* GRAPH_CLIENT_SECRET a second time/);
  });
});
