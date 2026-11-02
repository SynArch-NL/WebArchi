import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mailCredentialsFile, parseMailCredentials, previewMailEnv } from './preview-mail.mjs';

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
    previewMailEnv({ cacheDir: dir, webName: 'webarchi-preview.synarch.nl', required });

  it('refuses to start without the file or without the admin address, and says what it needs', () => {
    expect(() => env()).toThrow(/ADMIN_EMAIL=<address>/);
    expect(env(false).WEBARCHI_BOOTSTRAP_ADMIN_EMAIL).toBe('');
    write('SMTP_URL=smtp://relay.example:587\n');
    expect(() => env()).toThrow(/no ADMIN_EMAIL/);
  });

  it('takes the admin address alone: no relay, no mail variables', () => {
    write('# the first admin\nADMIN_EMAIL=Office@SynArch.nl\n');
    expect(env()).toEqual({
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'office@synarch.nl',
      WEBARCHI_SMTP_URL: '',
      WEBARCHI_SMTP_USER: '',
      WEBARCHI_SMTP_PASSWORD: '',
      WEBARCHI_MAIL_FROM: '',
      WEBARCHI_PUBLIC_WEB_URL: '',
    });
  });

  it('takes a complete relay, with the password as a secret and the web as the address the mail names', () => {
    write(
      'ADMIN_EMAIL=office@synarch.nl\nSMTP_URL=smtp://relay.example:587\nSMTP_USER=webarchi\n' +
        "SMTP_PASSWORD='a relay secret'\nMAIL_FROM=WebArchi <noreply@synarch.nl>\n",
    );
    expect(env()).toEqual({
      WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: 'office@synarch.nl',
      WEBARCHI_SMTP_URL: 'smtp://relay.example:587',
      WEBARCHI_SMTP_USER: 'webarchi',
      WEBARCHI_SMTP_PASSWORD: 'a relay secret',
      WEBARCHI_MAIL_FROM: 'WebArchi <noreply@synarch.nl>',
      WEBARCHI_PUBLIC_WEB_URL: 'https://webarchi-preview.synarch.nl:5273',
    });
  });

  it('refuses an incomplete relay, credentials in the URL, and unknown keys', () => {
    const refused = (text, message) => {
      write(text);
      expect(() => env()).toThrow(message);
    };
    refused(
      'ADMIN_EMAIL=a@b.nl\nSMTP_URL=smtp://relay.example:587\nSMTP_USER=x\n',
      /only together/,
    );
    refused('ADMIN_EMAIL=a@b.nl\nSMTP_URL=smtp://relay.example:587\n', /without MAIL_FROM/);
    refused(
      'ADMIN_EMAIL=a@b.nl\nSMTP_URL=smtp://user:pw@relay.example:587\nMAIL_FROM=a@b.nl\n',
      /not smtp/,
    );
    refused('ADMIN_EMAIL=a@b.nl\nMAIL_FROM=a@b.nl\n', /without SMTP_URL/);
    refused('ADMIN_EMAIL=a@b.nl\nSMTP_HOST=relay.example\n', /no KEY=VALUE/);
    expect(() => parseMailCredentials('nonsense')).toThrow(/line 1/);
  });
});
