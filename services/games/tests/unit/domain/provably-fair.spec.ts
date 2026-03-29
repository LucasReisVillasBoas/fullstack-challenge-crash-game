import { describe, it, expect } from 'bun:test';
import { createHash } from 'crypto';
import {
  ProvablyFairService,
  SYSTEM_GENESIS_SEED,
} from '../../../src/domain/provably-fair/provably-fair.service';

// ---------------------------------------------------------------------------
// Pre-computed test vectors (all expected values derived offline and hard-coded
// here so the tests never depend on runtime randomness).
//
// Vector 1 seeds:
//   serverSeed = 'aaa...a1'  (63 × 'a' + '1')
//   clientSeed = 'bbb...bb'  (64 × 'b')
//   nonce      = 1
//   → HMAC first 8 hex chars: ae658122  → h = 2925887778
//   → h % 33 === 0  → house edge → crashPoint = 1.00
//
// Vector 2 (non-house-edge example with same seeds, nonce=2):
//   nonce=2  → h = 255378835, h % 33 = 19  → crashPoint = 1.02
//
// House-edge vector (deadbeef/cafebabe seeds, nonce=76):
//   HMAC first 8 hex chars: 838c73a0  → h = 2207019936, h % 33 === 0
//   → crashPoint = 1.00
//
// Hash chain:
//   SHA256('aaa...a1') = '7359adfaf57eed91c3da9d0b6a88c54d5c9c1c24fe9851a3b35bc9f12132ec5d'
// ---------------------------------------------------------------------------

const V1_SERVER = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
const V1_CLIENT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const HE_SERVER = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
const HE_CLIENT = 'cafebabecafebabecafebabecafebabecafebabecafebabecafebabecafebabe';
const HE_NONCE  = 76;

const HASH_OF_V1_SERVER =
  '7359adfaf57eed91c3da9d0b6a88c54d5c9c1c24fe9851a3b35bc9f12132ec5d';

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('ProvablyFairService', () => {
  const svc = new ProvablyFairService();

  // -------------------------------------------------------------------------
  // Vector 1 — Determinism
  // -------------------------------------------------------------------------

  describe('Vector 1 — determinism', () => {
    it('calculateCrashPoint returns 1.00 for Vector 1 seeds with nonce=1 (house edge triggered)', () => {
      // h = 2925887778; 2925887778 % 33 === 0  → forced 1.00
      const cp = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 1);
      expect(cp).toBe(1.00);
    });

    it('returns the identical value on three consecutive calls (pure determinism)', () => {
      const cp1 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 1);
      const cp2 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 1);
      const cp3 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 1);
      expect(cp1).toBe(cp2);
      expect(cp2).toBe(cp3);
    });

    it('calculateCrashPoint returns 1.02 for Vector 1 seeds with nonce=2 (non-house-edge)', () => {
      // h = 255378835; h % 33 = 19  → floor((100 * e * 0.96) / (e - h)) / 100 = 1.02
      const cp = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 2);
      expect(cp).toBe(1.02);
    });

    it('returns the identical 1.02 on three consecutive calls for nonce=2', () => {
      const cp1 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 2);
      const cp2 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 2);
      const cp3 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 2);
      expect(cp1).toBe(cp2);
      expect(cp2).toBe(cp3);
    });

    it('different nonces produce different crash points', () => {
      const cp1 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 1);
      const cp3 = svc.calculateCrashPoint(V1_SERVER, V1_CLIENT, 3);
      // nonce=1 → 1.00, nonce=3 → 3.19  (both pre-computed)
      expect(cp1).not.toBe(cp3);
    });
  });

  // -------------------------------------------------------------------------
  // Vector 2 — House edge (h % 33 === 0 → 1.00)
  // -------------------------------------------------------------------------

  describe('Vector 2 — house edge', () => {
    it('returns exactly 1.00 when h % 33 === 0 (deadbeef/cafebabe seeds, nonce=76)', () => {
      // h = 2207019936; 2207019936 % 33 === 0
      const cp = svc.calculateCrashPoint(HE_SERVER, HE_CLIENT, HE_NONCE);
      expect(cp).toBe(1.00);
    });

    it('house edge crash point is always >= 1.00', () => {
      const cp = svc.calculateCrashPoint(HE_SERVER, HE_CLIENT, HE_NONCE);
      expect(cp).toBeGreaterThanOrEqual(1.00);
    });
  });

  // -------------------------------------------------------------------------
  // Vector 3 — Hash chain integrity
  // -------------------------------------------------------------------------

  describe('Vector 3 — hash chain', () => {
    it('hashServerSeed returns consistent SHA256 output for Vector 1 server seed', () => {
      const result = svc.hashServerSeed(V1_SERVER);
      expect(result).toBe(HASH_OF_V1_SERVER);
    });

    it('hashServerSeed produces the same digest on repeated calls', () => {
      const h1 = svc.hashServerSeed(V1_SERVER);
      const h2 = svc.hashServerSeed(V1_SERVER);
      expect(h1).toBe(h2);
    });

    it('generateClientSeed(serverSeed) equals hashServerSeed(serverSeed)', () => {
      // The hash chain rule: clientSeed[N] = SHA256(serverSeed[N-1])
      const clientSeed = svc.generateClientSeed(V1_SERVER);
      const hash       = svc.hashServerSeed(V1_SERVER);
      expect(clientSeed).toBe(hash);
    });

    it('generateClientSeed(serverSeed) matches a direct SHA256 computation', () => {
      const direct = createHash('sha256').update(V1_SERVER).digest('hex');
      expect(svc.generateClientSeed(V1_SERVER)).toBe(direct);
    });

    it('round-1 client seed (no previousServerSeed) is SHA256 of the genesis constant', () => {
      const expected = createHash('sha256').update(SYSTEM_GENESIS_SEED).digest('hex');
      expect(svc.generateClientSeed()).toBe(expected);
    });

    it('generateClientSeed with undefined falls back to genesis seed', () => {
      const withUndefined = svc.generateClientSeed(undefined);
      const withNothing   = svc.generateClientSeed();
      expect(withUndefined).toBe(withNothing);
    });
  });

  // -------------------------------------------------------------------------
  // Vector 4 — Verification
  // -------------------------------------------------------------------------

  describe('Vector 4 — verify()', () => {
    // Use nonce=2 for a non-trivial crash point (1.02)
    const CORRECT_CP = 1.02;

    it('returns true when server seed, client seed, nonce, and crash point are all correct', () => {
      expect(svc.verify(V1_SERVER, V1_CLIENT, 2, CORRECT_CP)).toBe(true);
    });

    it('returns false when the server seed is tampered', () => {
      const tampered = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
      expect(svc.verify(tampered, V1_CLIENT, 2, CORRECT_CP)).toBe(false);
    });

    it('returns false when the client seed is tampered', () => {
      const tampered = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
      expect(svc.verify(V1_SERVER, tampered, 2, CORRECT_CP)).toBe(false);
    });

    it('returns false when the nonce is different from the one used in the round', () => {
      // nonce=1 → 1.00, but we claim 1.02
      expect(svc.verify(V1_SERVER, V1_CLIENT, 1, CORRECT_CP)).toBe(false);
    });

    it('returns false when the claimed crash point is wrong', () => {
      expect(svc.verify(V1_SERVER, V1_CLIENT, 2, 99.99)).toBe(false);
    });

    it('returns false when both seed and crash point are wrong', () => {
      const tampered = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
      expect(svc.verify(tampered, V1_CLIENT, 2, 99.99)).toBe(false);
    });

    it('tolerates floating-point rounding within 0.001', () => {
      // 1.02 + 0.0005 is still within tolerance
      expect(svc.verify(V1_SERVER, V1_CLIENT, 2, 1.0205)).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Vector 5 — Range invariants over 1 000 generated crash points
  // -------------------------------------------------------------------------

  describe('Vector 5 — range invariants (1 000 samples)', () => {
    // Use fixed seeds and iterate nonce 0..999 for full reproducibility.
    const RANGE_SERVER = '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef';
    const RANGE_CLIENT = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const SAMPLES = 1_000;

    // Generate all samples once at suite level.
    const results: number[] = Array.from({ length: SAMPLES }, (_, n) =>
      svc.calculateCrashPoint(RANGE_SERVER, RANGE_CLIENT, n),
    );

    it('every crash point is >= 1.00', () => {
      expect(results.every((cp) => cp >= 1.00)).toBe(true);
    });

    it('at least one crash point equals exactly 1.00 (house edge is active)', () => {
      expect(results.some((cp) => cp === 1.00)).toBe(true);
    });

    it('at least one crash point is strictly greater than 2.00', () => {
      expect(results.some((cp) => cp > 2.00)).toBe(true);
    });

    it('no crash point is NaN or non-finite', () => {
      expect(results.every((cp) => Number.isFinite(cp))).toBe(true);
    });

    it('all crash points have at most 2 decimal places', () => {
      // Math.floor(...) / 100 guarantees at most 2 d.p.
      expect(
        results.every((cp) => Math.round(cp * 100) / 100 === cp),
      ).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // generateRoundSeeds — API surface / encapsulation
  // -------------------------------------------------------------------------

  describe('generateServerSeed — encapsulation', () => {
    it('generates a 64-character hex string (32 bytes)', () => {
      const seed = svc.generateServerSeed();
      expect(seed).toMatch(/^[0-9a-f]{64}$/);
    });

    it('generates a different seed on each call (statistical)', () => {
      const s1 = svc.generateServerSeed();
      const s2 = svc.generateServerSeed();
      // Probability of collision is astronomically small (1/2^256)
      expect(s1).not.toBe(s2);
    });

    it('hashServerSeed output is 64 hex chars (SHA256)', () => {
      const seed = svc.generateServerSeed();
      const hash = svc.hashServerSeed(seed);
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('hashServerSeed does not equal the raw server seed', () => {
      // Verifies the hash is applied, not a pass-through
      const seed = svc.generateServerSeed();
      const hash = svc.hashServerSeed(seed);
      expect(hash).not.toBe(seed);
    });
  });
});
