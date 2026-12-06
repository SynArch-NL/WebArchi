import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  chooseProfile,
  forgetPending,
  installerOutcome,
  keepProfile,
  notePending,
  pendingFile,
  profileFile,
  profileFlag,
  settleEarlierPending,
  settleFailedStart,
  settlePending,
} from './install-profile.mjs';

/** @type {string} */
let cacheDir;

/**
 * A preview without OneDB's volume: its first start, or after a removal with its volumes.
 * @returns {'absent'}
 */
const noVolume = () => 'absent';
/**
 * A stand-in for Docker that may not be asked.
 * @returns {never}
 */
const noDocker = () => {
  throw new Error('Docker was asked');
};

beforeEach(() => {
  cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-profile-'));
});

afterEach(() => {
  rmSync(cacheDir, { recursive: true, force: true });
});

describe('profileFlag', () => {
  it('reads --profile with a value, in both forms, past a literal --', () => {
    expect(profileFlag(['--', '--profile', 'demo'])).toBe('demo');
    expect(profileFlag(['--profile=empty'])).toBe('empty');
    expect(profileFlag(['--confirm'])).toBeUndefined();
  });

  it('refuses a missing or unknown profile', () => {
    expect(() => profileFlag(['--profile'])).toThrow('--profile needs a value');
    expect(() => profileFlag(['--profile', '--confirm'])).toThrow('--profile needs a value');
    expect(() => profileFlag(['--profile', 'full'])).toThrow('Unknown profile "full"');
  });
});

describe('chooseProfile and keepProfile', () => {
  it('gives the preview empty until a profile is asked for and kept, and then that one', () => {
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noVolume }),
    ).toEqual({ profile: 'empty', source: 'default' });
    expect(
      chooseProfile({
        cacheDir,
        stackName: 'preview',
        flags: ['--profile', 'demo'],
        volumePresence: noDocker,
      }),
    ).toEqual({ profile: 'demo', source: 'flag' });
    // Choosing keeps nothing, so an update that fails afterwards does not switch later updates.
    expect(existsSync(profileFile(cacheDir, 'preview'))).toBe(false);
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noVolume })
        .profile,
    ).toBe('empty');

    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8').trim()).toBe('demo');
    // A kept profile asks Docker nothing.
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noDocker }),
    ).toEqual({ profile: 'demo', source: 'kept' });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: ['--profile=empty'] })).toEqual({
      profile: 'empty',
      source: 'flag',
    });
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noDocker }),
    ).toEqual({ profile: 'empty', source: 'kept' });
  });

  it('ignores a kept file with an unknown profile while the preview has no data', () => {
    writeFileSync(profileFile(cacheDir, 'preview'), 'full\n');
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noVolume }),
    ).toEqual({ profile: 'empty', source: 'default' });
  });

  it('stops a plain update of a preview with data whose kept profile is lost (issue #370)', () => {
    // The preview had demo, with its demo model in OneDB's volume, and the kept file is gone: the
    // default empty would remove that model, so the choice stops and names the file.
    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    rmSync(profileFile(cacheDir, 'preview'));
    /** @type {string[]} */
    const asked = [];
    /**
     * @param {string} volume
     * @returns {'present'}
     */
    const withData = (volume) => {
      asked.push(volume);
      return 'present';
    };
    const lost = () =>
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: withData });
    expect(lost).toThrow(`${profileFile(cacheDir, 'preview')} is missing`);
    // It claims no demo model, and says which answer removes nothing (the review of #370).
    expect(lost).toThrow('would remove the demo model if the preview has one');
    expect(lost).toThrow('--profile demo keeps a demo model');
    expect(lost).toThrow('so it removes nothing; -- --profile empty removes a demo model');
    expect(asked).toContain('webarchi-preview_healthydata_postgres_data');

    // A damaged file is a lost one too.
    writeFileSync(profileFile(cacheDir, 'preview'), 'full\n');
    expect(lost).toThrow('names no known profile ("full")');

    // The way out: naming the profile, which the update then keeps.
    expect(
      chooseProfile({
        cacheDir,
        stackName: 'preview',
        flags: ['--profile', 'demo'],
        volumePresence: withData,
      }),
    ).toEqual({ profile: 'demo', source: 'flag' });
    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: withData }),
    ).toEqual({ profile: 'demo', source: 'kept' });
  });

  it('keeps the default of a first start, so a later plain update needs no flag (issue #370)', () => {
    /** @returns {'present'} */
    const withData = () => 'present';
    const first = chooseProfile({
      cacheDir,
      stackName: 'preview',
      flags: [],
      volumePresence: noVolume,
    });
    expect(first).toEqual({ profile: 'empty', source: 'default' });
    keepProfile({ cacheDir, stackName: 'preview', profile: first.profile });
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: withData }),
    ).toEqual({ profile: 'empty', source: 'kept' });
  });

  it('asks Docker nothing for the stacks whose profile is fixed', () => {
    for (const stackName of /** @type {const} */ (['test', 'production', 'demo'])) {
      expect(() =>
        chooseProfile({ cacheDir, stackName, flags: [], volumePresence: noDocker }),
      ).not.toThrow();
    }
  });

  it('always gives the smoke stack demo, and keeps nothing for it', () => {
    expect(chooseProfile({ cacheDir, stackName: 'test', flags: [] }).profile).toBe('demo');
    expect(
      chooseProfile({ cacheDir, stackName: 'test', flags: ['--profile', 'demo'] }).profile,
    ).toBe('demo');
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'test', flags: ['--profile', 'empty'] }),
    ).toThrow('always installs the profile demo');
    keepProfile({ cacheDir, stackName: 'test', profile: 'demo' });
    expect(existsSync(profileFile(cacheDir, 'test'))).toBe(false);
  });

  it('always gives the production stack empty, refuses demo, and keeps nothing (issue #137)', () => {
    expect(chooseProfile({ cacheDir, stackName: 'production', flags: [] })).toEqual({
      profile: 'empty',
      source: 'default',
    });
    expect(
      chooseProfile({ cacheDir, stackName: 'production', flags: ['--profile=empty'] }).profile,
    ).toBe('empty');
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'production', flags: ['--profile', 'demo'] }),
    ).toThrow('always installs the profile empty');
    // A kept file of the production stack, written by hand, counts for nothing.
    writeFileSync(profileFile(cacheDir, 'production'), 'demo\n');
    expect(chooseProfile({ cacheDir, stackName: 'production', flags: [] }).profile).toBe('empty');
    rmSync(profileFile(cacheDir, 'production'));
    keepProfile({ cacheDir, stackName: 'production', profile: 'empty' });
    expect(existsSync(profileFile(cacheDir, 'production'))).toBe(false);
  });

  it('always gives the demo stack demo, refuses empty, and keeps nothing (issue #286)', () => {
    expect(chooseProfile({ cacheDir, stackName: 'demo', flags: [] })).toEqual({
      profile: 'demo',
      source: 'default',
    });
    expect(chooseProfile({ cacheDir, stackName: 'demo', flags: ['--profile=demo'] }).profile).toBe(
      'demo',
    );
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'demo', flags: ['--profile', 'empty'] }),
    ).toThrow('The demo stack always installs the profile demo');
    // A kept file of the demo, written by hand, counts for nothing.
    writeFileSync(profileFile(cacheDir, 'demo'), 'empty\n');
    expect(chooseProfile({ cacheDir, stackName: 'demo', flags: [] }).profile).toBe('demo');
    rmSync(profileFile(cacheDir, 'demo'));
    keepProfile({ cacheDir, stackName: 'demo', profile: 'demo' });
    expect(existsSync(profileFile(cacheDir, 'demo'))).toBe(false);
  });
});

describe('the profile noted by an update with --profile (issue #401)', () => {
  /**
   * @param {string} id
   * @param {string} startedAt
   * @param {string} profile
   */
  const container = (id, startedAt, profile) => ({
    id,
    startedAt,
    env: ['PATH=/usr/local/bin', `WEBARCHI_INSTALL_PROFILE=${profile}`],
  });
  const before = { id: 'a1', startedAt: '2026-12-05T10:00:00.5Z' };
  /** @type {string[]} */
  let warnings;
  /** @param {string} message */
  const warn = (message) => {
    warnings.push(message);
  };
  beforeEach(() => {
    warnings = [];
  });
  /** @param {string} profile @param {{ id: string, startedAt: string } | null} installer */
  const note = (profile, installer) =>
    notePending({
      cacheDir,
      stackName: 'preview',
      profile,
      source: 'flag',
      inspect: () => (installer === null ? null : { ...installer, env: [] }),
    });
  const kept = () => readFileSync(profileFile(cacheDir, 'preview'), 'utf8');

  it('tells a start by the container and its StartedAt as Docker gives them, not by a clock', () => {
    // The same container started again, also with a StartedAt before the noted one.
    expect(installerOutcome(before, container('a1', '2026-12-05T10:00:01Z', 'demo'), 'demo')).toBe(
      'started',
    );
    expect(installerOutcome(before, container('a1', '2026-12-05T09:00:00Z', 'demo'), 'demo')).toBe(
      'started',
    );
    // A container made anew, which started; none before it.
    expect(installerOutcome(before, container('b2', before.startedAt, 'demo'), 'demo')).toBe(
      'started',
    );
    expect(installerOutcome(null, container('b2', '2026-12-05T10:00:01Z', 'demo'), 'demo')).toBe(
      'started',
    );
    // Unchanged, made anew but never started, with another profile, or with one of the same prefix.
    expect(installerOutcome(before, container('a1', before.startedAt, 'demo'), 'demo')).toBe(
      'not-started',
    );
    expect(installerOutcome(before, container('b2', '0001-01-01T00:00:00Z', 'demo'), 'demo')).toBe(
      'not-started',
    );
    expect(installerOutcome(null, container('b2', '', 'demo'), 'demo')).toBe('not-started');
    expect(installerOutcome(before, container('b2', '2026-12-05T10:00:01Z', 'empty'), 'demo')).toBe(
      'not-started',
    );
    expect(
      installerOutcome(
        before,
        container('b2', '2026-12-05T10:00:01Z', 'demo-archisurance'),
        'demo',
      ),
    ).toBe('not-started');
    // No container then or now; one that is gone since, of which Docker can no longer say.
    expect(installerOutcome(null, null, 'demo')).toBe('not-started');
    expect(installerOutcome(before, null, 'demo')).toBe('unknown');
  });

  it('notes the profile and the container before the start, for a profile asked for only', () => {
    // What is noted is returned as well, for the update to keep in memory.
    expect(note('demo', before)).toEqual({ profile: 'demo', installer: before });
    expect(JSON.parse(readFileSync(pendingFile(cacheDir, 'preview'), 'utf8'))).toEqual({
      profile: 'demo',
      installer: before,
    });
    forgetPending({ cacheDir, stackName: 'preview' });
    for (const source of ['default', 'kept']) {
      expect(
        notePending({ cacheDir, stackName: 'preview', profile: 'demo', source, inspect: noDocker }),
      ).toBeNull();
    }
    for (const stackName of ['test', 'production', 'demo']) {
      expect(
        notePending({ cacheDir, stackName, profile: 'demo', source: 'flag', inspect: noDocker }),
      ).toBeNull();
    }
    expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
    expect(() => note('demo', null)).not.toThrow();
    expect(() =>
      notePending({
        cacheDir,
        stackName: 'preview',
        profile: 'demo',
        source: 'flag',
        inspect: () => {
          throw new Error('Cannot connect to the Docker daemon');
        },
      }),
    ).toThrow(/Cannot connect to the Docker daemon.*No container has been changed/);
  });

  it('keeps the profile once the installer started with it, and the earlier one else, saying which', () => {
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    note('demo', before);
    const started = container('a1', '2026-12-05T10:00:02Z', 'demo');
    expect(
      settlePending({
        cacheDir,
        stackName: 'preview',
        when: 'failed',
        inspect: () => started,
        warn,
      }),
    ).toBe('started');
    expect(kept()).toBe('demo\n');
    expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
    expect(warnings.at(-1)).toContain(
      'so the preview keeps demo: a plain update installs it again',
    );
    // Back to empty, stopped before the installer: demo stays, and the flag is named.
    note('empty', started);
    expect(
      settlePending({
        cacheDir,
        stackName: 'preview',
        when: 'failed',
        inspect: () => started,
        warn,
      }),
    ).toBe('not-started');
    expect(kept()).toBe('demo\n');
    expect(warnings.at(-1)).toBe(
      'preview: this update stopped before the installer started with the profile empty, so the ' +
        'preview keeps its earlier profile demo, which a plain update installs; give -- --profile ' +
        'empty again to switch it.',
    );
    // The profile that is kept already: nothing to switch.
    note('demo', started);
    settlePending({ cacheDir, stackName: 'preview', when: 'failed', inspect: () => started, warn });
    expect(warnings.at(-1)).toContain(
      'keeps demo, the profile asked for, so a plain update installs it.',
    );
    // No kept profile: what a plain update does then.
    rmSync(profileFile(cacheDir, 'preview'));
    note('demo', null);
    settlePending({ cacheDir, stackName: 'preview', when: 'earlier', inspect: () => null, warn });
    expect(warnings.at(-1)).toContain('an earlier update that did not finish stopped before');
    expect(warnings.at(-1)).toContain('keeps no profile: a plain update installs the default');
    expect(existsSync(profileFile(cacheDir, 'preview'))).toBe(false);
  });

  it('keeps the note when it cannot say, and then stops a plain update only', () => {
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    note('demo', before);
    const silent = () => {
      throw new Error('Cannot connect to the Docker daemon');
    };
    for (const inspect of [silent, () => null]) {
      expect(settlePending({ cacheDir, stackName: 'preview', when: 'failed', inspect, warn })).toBe(
        'unknown',
      );
      expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(true);
      expect(kept()).toBe('empty\n');
    }
    expect(warnings[0]).toContain('Cannot connect to the Docker daemon');
    expect(warnings[1]).toContain('its container is gone');
    expect(() =>
      settleEarlierPending({ cacheDir, stackName: 'preview', flags: [], inspect: silent, warn }),
    ).toThrow(/Name the profile.*No container has been changed/);
    expect(() =>
      settleEarlierPending({
        cacheDir,
        stackName: 'preview',
        flags: ['--profile', 'empty'],
        inspect: silent,
        warn,
      }),
    ).not.toThrow();
    // A note that does not parse, or names no known profile or no container.
    for (const text of ['{', '{"profile":"other","installer":null}', '{"profile":"demo"}']) {
      writeFileSync(pendingFile(cacheDir, 'preview'), text);
      expect(
        settlePending({ cacheDir, stackName: 'preview', when: 'earlier', inspect: noDocker, warn }),
      ).toBe('unknown');
    }
  });

  it('names the profile of the action that settles an earlier note instead of the flag to give', () => {
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    const started = container('a1', '2026-12-05T10:00:02Z', 'demo');
    const settle = (
      /** @type {() => import('./install-profile.mjs').Installer | null} */ inspect,
    ) =>
      settlePending({
        cacheDir,
        stackName: 'preview',
        when: 'earlier',
        asked: 'demo',
        inspect,
        warn,
      });
    note('demo', before);
    expect(settle(() => container('a1', before.startedAt, 'demo'))).toBe('not-started');
    expect(warnings.at(-1)).toBe(
      'preview: an earlier update that did not finish stopped before the installer started with ' +
        'the profile demo, so the preview keeps its earlier profile empty; this update goes on ' +
        'with -- --profile demo, which it notes in turn.',
    );
    note('empty', before);
    expect(settle(() => started)).toBe('not-started');
    expect(warnings.at(-1)).toContain('keeps empty, the profile asked for; this update goes on');
    note('demo', before);
    expect(settle(() => started)).toBe('started');
    expect(warnings.at(-1)).toContain(
      'so the preview keeps demo; this update goes on with -- --profile demo',
    );
    note('demo', before);
    expect(settle(() => null)).toBe('unknown');
    expect(warnings.at(-1)).toContain(
      'or for good when the container is gone, a plain update stops',
    );
    expect(warnings.at(-1)).toContain('; this update goes on with -- --profile demo');
    for (const message of warnings) {
      expect(message).not.toContain('again to switch it');
      expect(message).not.toContain('a plain update installs it');
    }
  });

  it('settles before a removal at once, and writes the note again without the container when the installer had not started', () => {
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    const started = container('a1', '2026-12-05T10:00:02Z', 'demo');
    // A note of round two of this pull request held the update's process: it is ignored.
    writeFileSync(
      pendingFile(cacheDir, 'preview'),
      `${JSON.stringify({ profile: 'demo', installer: before, pid: process.pid })}\n`,
    );
    expect(
      settlePending({
        cacheDir,
        stackName: 'preview',
        when: 'removal',
        inspect: () => container('a1', before.startedAt, 'demo'),
        warn,
      }),
    ).toBe('not-started');
    expect(warnings.at(-1)).toBe(
      'preview: an update that did not settle its note had not started the installer with the ' +
        'profile demo, so the preview keeps its earlier profile empty, which a plain update ' +
        'installs; give -- --profile demo again to switch it. The note stays, without the ' +
        'container that this removes: an update that still runs, or the next update when that ' +
        'one is interrupted, keeps demo once an installer starts with it from here (issue #401).',
    );
    // The `pid` field is gone, and so is the container, which the removal is about to remove.
    expect(readFileSync(pendingFile(cacheDir, 'preview'), 'utf8')).toBe(
      '{"profile":"demo","installer":null}\n',
    );
    // Such a note never gives `unknown`: with no container, the installer did not start after
    // it; with one that ran with the profile, it did.
    for (const [now, outcome, profile] of /** @type {const} */ ([
      [null, 'not-started', 'empty\n'],
      [container('b2', '2026-12-05T10:00:02Z', 'empty'), 'not-started', 'empty\n'],
      [started, 'started', 'demo\n'],
    ])) {
      note('demo', null);
      expect(
        settlePending({
          cacheDir,
          stackName: 'preview',
          when: 'earlier',
          inspect: () => now,
          warn,
        }),
      ).toBe(outcome);
      expect(kept()).toBe(profile);
      expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
    }
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    // A removal with the volumes forgets the note with the data.
    note('demo', before);
    expect(
      settlePending({
        cacheDir,
        stackName: 'preview',
        when: 'removal',
        withVolumes: true,
        inspect: () => container('a1', before.startedAt, 'demo'),
        warn,
      }),
    ).toBe('not-started');
    expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
    expect(warnings.at(-1)).toContain(
      'to switch it. An update that still runs settles what its installer starts from here ' +
        'itself (issue #401).',
    );
    // A note written again by a removal, settled by the next removal, stays as it is.
    note('demo', null);
    expect(
      settlePending({ cacheDir, stackName: 'preview', when: 'removal', inspect: () => null, warn }),
    ).toBe('not-started');
    expect(readFileSync(pendingFile(cacheDir, 'preview'), 'utf8')).toBe(
      '{"profile":"demo","installer":null}\n',
    );
    note('demo', before);
    expect(
      settlePending({
        cacheDir,
        stackName: 'preview',
        when: 'removal',
        inspect: () => started,
        warn,
      }),
    ).toBe('started');
    expect(kept()).toBe('demo\n');
    expect(warnings.at(-1)).toContain(
      'the installer started with the profile demo in an update that did not settle its note, so ' +
        'the preview keeps demo',
    );
  });

  describe('after a failed start, from what the update noted', () => {
    const started = container('b2', '2026-12-05T10:00:02Z', 'demo');
    /** @param {() => import('./install-profile.mjs').Installer | null} inspect */
    const settle = (inspect, noted = note('demo', before)) =>
      settleFailedStart({ cacheDir, stackName: 'preview', noted, inspect, warn });
    /** The update noted demo; a `down` that ran meanwhile settled the note as not started. */
    const settledMeanwhile = () => {
      const noted = note('demo', before);
      forgetPending({ cacheDir, stackName: 'preview' });
      return noted;
    };
    beforeEach(() => {
      keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    });

    it('settles its note while it is there, as settlePending does', () => {
      expect(settle(() => started)).toBe('started');
      expect(kept()).toBe('demo\n');
      expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
      expect(warnings.at(-1)).toContain(
        'the installer started with the profile demo in this update,',
      );
      // Nothing noted: nothing to settle, and Docker is not asked.
      expect(
        settleFailedStart({ cacheDir, stackName: 'preview', noted: null, inspect: noDocker, warn }),
      ).toBe('none');
    });

    it('keeps the profile once the installer started after its note, when another action settled the note', () => {
      expect(settle(() => started, settledMeanwhile())).toBe('started');
      expect(kept()).toBe('demo\n');
      expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
      expect(warnings.at(-1)).toBe(
        'preview: the installer started with the profile demo in this update (a down or destroy ' +
          "that ran meanwhile settled this update's note), so the preview keeps demo: a plain " +
          'update installs it again (issue #401).',
      );
    });

    it('keeps the earlier profile when the installer did not start after its note', () => {
      for (const now of [
        container('a1', before.startedAt, 'demo'),
        container('b2', '2026-12-05T10:00:02Z', 'empty'),
        container('b2', '0001-01-01T00:00:00Z', 'demo'),
      ]) {
        expect(settle(() => now, settledMeanwhile())).toBe('not-started');
        expect(kept()).toBe('empty\n');
      }
      expect(warnings.at(-1)).toBe(
        'preview: this update stopped before the installer started with the profile demo (a down ' +
          "or destroy that ran meanwhile settled this update's note), so the preview keeps its " +
          'earlier profile empty, which a plain update installs; give -- --profile demo again to ' +
          'switch it.',
      );
    });

    it('says that it cannot tell, what is kept, and the flag to give, when the container is gone or Docker cannot say', () => {
      expect(settle(() => null, settledMeanwhile())).toBe('unknown');
      expect(kept()).toBe('empty\n');
      expect(existsSync(pendingFile(cacheDir, 'preview'))).toBe(false);
      expect(warnings.at(-1)).toBe(
        'preview: whether the installer started with the profile demo in this update is not ' +
          "known: a down or destroy that ran meanwhile settled this update's note, and the " +
          "installer's container is gone, so it may have installed demo already. The preview " +
          'keeps its earlier profile empty, which a plain update installs; give -- --profile demo ' +
          'again to switch it (issue #401).',
      );
      const silent = () => {
        throw new Error('Cannot connect to the Docker daemon');
      };
      expect(settle(silent, settledMeanwhile())).toBe('unknown');
      expect(warnings.at(-1)).toContain(
        'and Docker could not say: Cannot connect to the Docker daemon, so it may have installed demo',
      );
      // The removal kept demo already: nothing is lost, and no flag is needed.
      keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
      expect(settle(() => null, settledMeanwhile())).toBe('unknown');
      expect(kept()).toBe('demo\n');
      expect(warnings.at(-1)).toContain(
        'The preview keeps demo, the profile asked for, so a plain update installs it (issue #401).',
      );
    });
  });

  it('asks Docker nothing without a note, or for another stack', () => {
    for (const stackName of ['preview', 'test', 'production', 'demo']) {
      expect(settlePending({ cacheDir, stackName, when: 'failed', inspect: noDocker, warn })).toBe(
        'none',
      );
    }
    expect(warnings).toEqual([]);
  });
});
