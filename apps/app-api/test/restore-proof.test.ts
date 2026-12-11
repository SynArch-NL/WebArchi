// The proof that a replaceModel restores a content that its model held (issue #488): it holds for
// the model and the version that the app-api signed, under its keys, and for nothing else.

import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { MAX_RESTORE_PROOF_LENGTH, restoreProofs } from '../src/models/restore-proof.ts';

const VERSION = '0123456789abcdef0123456789abcdef';
const OTHER_VERSION = 'fedcba9876543210fedcba9876543210';
const MODEL = 'https://example.org/model/m1';

function keys() {
  const key = randomBytes(32);
  return { current: key, accepted: [key] };
}

describe('the proof of a restored content (#488)', () => {
  it('names the version that it was signed for, for that model alone', () => {
    const proofs = restoreProofs(keys());
    const proof = proofs.sign(MODEL, VERSION);
    expect(proof.length).toBeLessThanOrEqual(MAX_RESTORE_PROOF_LENGTH);
    expect(proofs.verify(MODEL, proof)).toBe(VERSION);
    expect(proofs.verify('https://example.org/model/m2', proof)).toBeUndefined();
    expect(proofs.verify(MODEL, undefined)).toBeUndefined();
  });

  it('refuses a proof that the app-api did not sign', () => {
    const proofs = restoreProofs(keys());
    const proof = proofs.sign(MODEL, VERSION);
    const mac = proof.slice(VERSION.length + 1);
    // Another version under the same MAC, another MAC, a MAC cut short, and no MAC at all.
    expect(proofs.verify(MODEL, `${OTHER_VERSION}.${mac}`)).toBeUndefined();
    expect(proofs.verify(MODEL, `${VERSION}.${'A'.repeat(mac.length)}`)).toBeUndefined();
    expect(proofs.verify(MODEL, `${VERSION}.${mac.slice(0, 10)}`)).toBeUndefined();
    expect(proofs.verify(MODEL, VERSION)).toBeUndefined();
    expect(proofs.verify(MODEL, `not-a-version.${mac}`)).toBeUndefined();
    // Signed under another key: another installation, or a key that a restart replaced.
    expect(restoreProofs(keys()).verify(MODEL, proof)).toBeUndefined();
    expect(restoreProofs().verify(MODEL, restoreProofs().sign(MODEL, VERSION))).toBeUndefined();
  });

  it('holds under the key before a rotation, as a session token does', () => {
    const before = keys();
    const proof = restoreProofs(before).sign(MODEL, VERSION);
    const after = randomBytes(32);
    const rotated = restoreProofs({ current: after, accepted: [after, before.current] });
    expect(rotated.verify(MODEL, proof)).toBe(VERSION);
  });
});
