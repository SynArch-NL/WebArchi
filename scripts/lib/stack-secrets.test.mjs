// The generated secrets of a stack by the kind of the call (issue #321): what a start writes and
// when, what a check or a reading action refuses, and that `stop`, `down` and `destroy` read
// nothing. Docker's answer is a stand-in here; scripts/lib/stack-command.test.mjs runs the script
// itself, with Docker's real question.

import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SMOKE_ADMIN_PASSWORD,
  SMOKE_SESSION_KEY,
  adminPasswordFile,
  sessionKeyFile,
} from './app-api-secrets.mjs';
import {
  SMOKE_POSTGRES_PASSWORD,
  postgresDataVolume,
  postgresPasswordFile,
} from './healthydata-database.mjs';
import {
  SMOKE_CA_PROVISIONER_PASSWORD,
  caDataVolume,
  caPasswordFile,
  fingerprintPinFile,
  pinFingerprint,
} from './pki.mjs';
import { GENERATED_SECRET_STACKS, UNUSED_SECRET_PLACEHOLDER } from './secret-file.mjs';
import { REPO_ROOT, STACKS } from './healthydata.mjs';
import {
  SECRET_KINDS,
  generatedSecretsEnv,
  haltEnvironment,
  haltVariables,
  startVariables,
} from './stack-secrets.mjs';

const FILES = {
  WEBARCHI_CA_PROVISIONER_PASSWORD: caPasswordFile,
  WEBARCHI_POSTGRES_PASSWORD: postgresPasswordFile,
  WEBARCHI_SESSION_KEY: sessionKeyFile,
  WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD: adminPasswordFile,
};
const VARIABLES = Object.keys(FILES);
const NAMES = {
  WEBARCHI_POSTGRES_PASSWORD: 'postgres-password',
  WEBARCHI_SESSION_KEY: 'session-key',
  WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD: 'admin-password',
};
const absent = () => 'absent';
const present = () => 'present';
const unasked = () => {
  throw new Error('Docker was asked');
};

describe('the generated secrets of a stack by the kind of the call (#321)', () => {
  let cacheDir;
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-stack-secrets-'));
  });
  afterEach(() => {
    rmSync(cacheDir, { recursive: true, force: true });
  });
  const secrets = (options) => generatedSecretsEnv({ cacheDir, stackName: 'preview', ...options });
  /** The four files of a stack with a value each, but the `lost` variables'. */
  const keep = (stackName, lost = []) => {
    for (const variable of VARIABLES) {
      if (!lost.includes(variable)) {
        writeFileSync(FILES[variable](cacheDir, stackName), `kept ${variable}\n`, { mode: 0o600 });
      }
    }
  };
  const kept = Object.fromEntries(VARIABLES.map((variable) => [variable, `kept ${variable}`]));

  it('has no default kind, and takes no other', () => {
    expect(SECRET_KINDS).toEqual(['start', 'check', 'read', 'halt']);
    for (const kind of [undefined, '', 'stop', true]) {
      expect(() => secrets({ kind, volumePresence: unasked })).toThrow('without a kind of action');
    }
    expect(readdirSync(cacheDir)).toEqual([]);
  });

  describe.each(GENERATED_SECRET_STACKS)('of %s', (stackName) => {
    it('a first start generates the four, and writes them only when the caller says so', () => {
      const { values, write } = secrets({ stackName, kind: 'start', volumePresence: absent });
      expect(Object.keys(values)).toEqual(VARIABLES);
      expect(new Set(Object.values(values)).size).toBe(4);
      expect(readdirSync(cacheDir)).toEqual([]);
      write();
      for (const variable of VARIABLES) {
        const file = FILES[variable](cacheDir, stackName);
        expect(readFileSync(file, 'utf8')).toBe(`${values[variable]}\n`);
        expect(statSync(file).mode & 0o777).toBe(0o600);
        expect(values[variable]).not.toBe(UNUSED_SECRET_PLACEHOLDER);
      }
      // A second run of the write writes nothing again, and a later start reads the files.
      rmSync(caPasswordFile(cacheDir, stackName));
      write();
      expect(existsSync(caPasswordFile(cacheDir, stackName))).toBe(false);
    });

    it.each(['start', 'check', 'read'])(
      '%s reads the files of a stack that is there, each into its own variable',
      (kind) => {
        keep(stackName);
        const { values, write } = secrets({ stackName, kind, volumePresence: unasked });
        expect(values).toEqual(kept);
        write();
        expect(readFileSync(sessionKeyFile(cacheDir, stackName), 'utf8')).toBe(
          'kept WEBARCHI_SESSION_KEY\n',
        );
      },
    );

    it.each(VARIABLES.flatMap((variable) => SECRET_KINDS.slice(0, 3).map((k) => [k, variable])))(
      '%s refuses a lost %s while the volume is there, names the file and writes nothing',
      (kind, variable) => {
        keep(stackName, [variable]);
        const asked = [];
        expect(() =>
          secrets({
            stackName,
            kind,
            volumePresence: (volume) => {
              asked.push(volume);
              return 'present';
            },
          }),
        ).toThrow(`${FILES[variable](cacheDir, stackName)} is missing, while the stack has`);
        expect(asked).toEqual([
          variable === 'WEBARCHI_CA_PROVISIONER_PASSWORD'
            ? caDataVolume(stackName)
            : postgresDataVolume(stackName),
        ]);
        expect(existsSync(FILES[variable](cacheDir, stackName))).toBe(false);
      },
    );

    it('halt reads no file, asks Docker nothing, refuses nothing and writes nothing', () => {
      const expected = { WEBARCHI_POSTGRES_PASSWORD: UNUSED_SECRET_PLACEHOLDER };
      // Every file lost while the volumes are there.
      let halted = secrets({ stackName, kind: 'halt', volumePresence: unasked });
      expect(halted.values).toEqual(expected);
      halted.write();
      expect(readdirSync(cacheDir)).toEqual([]);
      // Files that are there, one of them open to others, one empty: none is read.
      keep(stackName);
      chmodSync(sessionKeyFile(cacheDir, stackName), 0o644);
      writeFileSync(adminPasswordFile(cacheDir, stackName), '');
      halted = secrets({ stackName, kind: 'halt', volumePresence: unasked });
      expect(halted.values).toEqual(expected);
    });

    it('check and read write nothing for a stack that is not there, and get the placeholder', () => {
      for (const kind of ['check', 'read']) {
        const { values, write } = secrets({ stackName, kind, volumePresence: absent });
        write();
        expect(values).toEqual(
          Object.fromEntries(VARIABLES.map((variable) => [variable, UNUSED_SECRET_PLACEHOLDER])),
        );
        expect(readdirSync(cacheDir)).toEqual([]);
      }
    });

    it('a start refuses a file that holds the placeholder, which is no secret', () => {
      keep(stackName);
      writeFileSync(sessionKeyFile(cacheDir, stackName), `${UNUSED_SECRET_PLACEHOLDER}\n`);
      expect(() => secrets({ stackName, kind: 'start', volumePresence: unasked })).toThrow(
        `WEBARCHI_SESSION_KEY of ${stackName} would be the placeholder`,
      );
    });

    it.each(Object.entries(NAMES))(
      'a start writes a lost %s anew for --new-secret %s, that one alone and only by the write',
      (variable, name) => {
        keep(stackName, [variable]);
        const { values, write } = secrets({
          stackName,
          kind: 'start',
          newSecrets: [name],
          volumePresence: unasked,
        });
        expect(values).toEqual({ ...kept, [variable]: values[variable] });
        expect(values[variable]).not.toBe(kept[variable]);
        expect(existsSync(FILES[variable](cacheDir, stackName))).toBe(false);
        write();
        expect(readFileSync(FILES[variable](cacheDir, stackName), 'utf8')).toBe(
          `${values[variable]}\n`,
        );
        // The other names refuse the file that is there, and leave the lost one lost.
        rmSync(FILES[variable](cacheDir, stackName));
        for (const other of Object.values(NAMES).filter((value) => value !== name)) {
          expect(() =>
            secrets({ stackName, kind: 'start', newSecrets: [other], volumePresence: present }),
          ).toThrow(
            /replaces a lost file only[^]*is missing, while|is missing, while[^]*replaces a lost file only/,
          );
        }
        expect(existsSync(FILES[variable](cacheDir, stackName))).toBe(false);
      },
    );

    it('a start with one of two lost secrets named writes neither, and names the other', () => {
      keep(stackName, ['WEBARCHI_SESSION_KEY', 'WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD']);
      let message = '';
      try {
        secrets({
          stackName,
          kind: 'start',
          newSecrets: ['session-key'],
          volumePresence: present,
        });
      } catch (error) {
        message = error.message;
      }
      expect(message).toContain(`${adminPasswordFile(cacheDir, stackName)} is missing`);
      expect(message).not.toContain(sessionKeyFile(cacheDir, stackName));
      expect(existsSync(sessionKeyFile(cacheDir, stackName))).toBe(false);
      // With both names the start goes on.
      const both = secrets({
        stackName,
        kind: 'start',
        newSecrets: ['session-key', 'admin-password'],
        volumePresence: unasked,
      });
      both.write();
      expect(existsSync(sessionKeyFile(cacheDir, stackName))).toBe(true);
      expect(existsSync(adminPasswordFile(cacheDir, stackName))).toBe(true);
    });

    it('names every lost file in one message, and says once that Docker cannot say', () => {
      let message = '';
      try {
        secrets({ stackName, kind: 'start', volumePresence: present });
      } catch (error) {
        message = error.message;
      }
      for (const variable of VARIABLES) {
        expect(message).toContain(`${FILES[variable](cacheDir, stackName)} is missing`);
      }
      expect(message.split('\n')).toHaveLength(4);
      expect(() =>
        secrets({
          stackName,
          kind: 'check',
          volumePresence: () => {
            throw new Error('docker volume inspect failed');
          },
        }),
      ).toThrow(/^docker volume inspect failed$/);
    });

    it.each(['check', 'read', 'halt'])('%s takes no --new-secret', (kind) => {
      keep(stackName, ['WEBARCHI_SESSION_KEY']);
      expect(() =>
        secrets({ stackName, kind, newSecrets: ['session-key'], volumePresence: unasked }),
      ).toThrow('--new-secret writes a lost secret anew at a start');
      expect(existsSync(sessionKeyFile(cacheDir, stackName))).toBe(false);
    });

    it('a check that keeps the CA refuses a lost pin too, and no other kind asks for it', () => {
      keep(stackName);
      const check = (options) =>
        secrets({ stackName, kind: 'check', volumePresence: present, ...options });
      expect(() => check({ keepsCa: true })).toThrow(
        `${fingerprintPinFile(cacheDir, stackName)} is missing, while the stack has the Docker volume ${caDataVolume(stackName)}`,
      );
      // A reset that removes the CA with its pin, and the other kinds: Docker is not asked.
      expect(check({ volumePresence: unasked }).values).toEqual(kept);
      for (const kind of ['start', 'read', 'halt']) {
        expect(() =>
          secrets({ stackName, kind, keepsCa: true, volumePresence: unasked }),
        ).not.toThrow();
      }
      // A stack whose CA has no volume yet, and one whose pin is there.
      expect(check({ keepsCa: true, volumePresence: absent }).values).toEqual(kept);
      pinFingerprint(cacheDir, 'ab'.repeat(32), stackName);
      expect(check({ keepsCa: true, volumePresence: unasked }).values).toEqual(kept);
      // A lost pin and a lost secret are named together.
      rmSync(fingerprintPinFile(cacheDir, stackName));
      rmSync(sessionKeyFile(cacheDir, stackName));
      expect(() => check({ keepsCa: true })).toThrow(
        /-session-key is missing[^]*-ca-fingerprint is missing/,
      );
    });
  });

  it('gives the smoke stack its fixed values whatever the kind, and writes nothing', () => {
    for (const kind of SECRET_KINDS) {
      const { values, write } = secrets({ stackName: 'test', kind, volumePresence: unasked });
      write();
      expect(values).toEqual({
        WEBARCHI_CA_PROVISIONER_PASSWORD: SMOKE_CA_PROVISIONER_PASSWORD,
        WEBARCHI_POSTGRES_PASSWORD: SMOKE_POSTGRES_PASSWORD,
        WEBARCHI_SESSION_KEY: SMOKE_SESSION_KEY,
        WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD: SMOKE_ADMIN_PASSWORD,
      });
    }
    expect(() =>
      secrets({ stackName: 'test', kind: 'start', newSecrets: ['session-key'] }),
    ).toThrow('--new-secret writes a lost secret anew at a start');
    expect(readdirSync(cacheDir)).toEqual([]);
  });
});

describe('the variables of stop, down and destroy (#321)', () => {
  const composeDir = join(REPO_ROOT, 'infra', 'docker');
  /** The variables that a compose file requires: written `${NAME:?...}` or `${NAME?...}`. */
  const required = (composeFile) => [
    ...new Set(
      [...readFileSync(composeFile, 'utf8').matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*):?\?/g)].map(
        (match) => match[1],
      ),
    ),
  ];

  it('are held against every compose file of a stack', () => {
    const files = readdirSync(composeDir)
      .filter((name) => /^docker-compose\..*\.yml$/.test(name))
      .map((name) => join(composeDir, name));
    expect(files.length).toBeGreaterThan(0);
    expect(
      Object.values(STACKS)
        .map((stack) => stack.composeFile)
        .sort(),
    ).toEqual(files.sort());
  });

  it.each(Object.keys(STACKS))(
    'give %s a value for every variable that its compose file requires, read from no file',
    (stackName) => {
      const names = required(STACKS[stackName].composeFile);
      // The parse finds something: every compose file requires at least PostgreSQL's password.
      expect(names).toContain('WEBARCHI_POSTGRES_PASSWORD');
      const variables = haltVariables(stackName);
      for (const name of names) {
        expect(variables[name], `${name} of ${stackName}`).toEqual(expect.any(String));
        expect(variables[name].trim(), `${name} of ${stackName}`).not.toBe('');
      }
    },
  );

  it.each(GENERATED_SECRET_STACKS)(
    "win over what the caller of %s left set, and keep the rest of the caller's own",
    (stack) => {
      const variables = haltVariables(stack);
      const left = Object.fromEntries(Object.keys(variables).map((name) => [name, 'left-set']));
      const env = haltEnvironment(stack, { ...left, PATH: '/somewhere' });
      expect(env).toEqual({ ...variables, PATH: '/somewhere' });
    },
  );

  it.each(GENERATED_SECRET_STACKS)('give %s no secret, setting or address of its own', (stack) => {
    const variables = haltVariables(stack);
    expect(variables.WEBARCHI_POSTGRES_PASSWORD).toBe(UNUSED_SECRET_PLACEHOLDER);
    for (const name of [
      'WEBARCHI_CA_PROVISIONER_PASSWORD',
      'WEBARCHI_SESSION_KEY',
      'WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD',
      'WEBARCHI_CA_FINGERPRINT',
    ]) {
      expect(variables, name).not.toHaveProperty(name);
    }
    const names = Object.entries(variables).filter(([name]) => name.endsWith('_WEB_NAME'));
    expect(names).toHaveLength(1);
    expect(names[0][1]).toBe(`${stack}.invalid`);
  });
});

describe('the variables of a start, and the write of its secrets (#321)', () => {
  it('writes once the variables are read and every other refusal has passed', () => {
    const order = [];
    const env = startVariables({
      variables: () => {
        order.push('variables');
        return { env: { NAME: 'value' }, write: () => order.push('write') };
      },
      refuse: (variables) => order.push(`refuse ${variables.NAME}`),
    });
    expect(env).toEqual({ NAME: 'value' });
    expect(order).toEqual(['variables', 'refuse value', 'write']);
  });

  it('writes nothing when a refusal stops the start', () => {
    const write = vi.fn();
    expect(() =>
      startVariables({
        variables: () => ({ env: {}, write }),
        refuse: () => {
          throw new Error('the checkout changed after it was checked');
        },
      }),
    ).toThrow('the checkout changed');
    expect(write).not.toHaveBeenCalled();
    expect(() =>
      startVariables({
        variables: () => {
          throw new Error('a file is missing');
        },
        refuse: () => {},
      }),
    ).toThrow('a file is missing');
  });
});
