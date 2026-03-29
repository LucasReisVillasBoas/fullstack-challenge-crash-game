import { createHmac, createHash, randomBytes } from 'crypto';
import {
  InvalidServerSeedError,
  InvalidClientSeedError,
} from './provably-fair.errors';

/**
 * Well-known constant used as the client seed for round 1.
 * Published openly so any player can independently verify the genesis state.
 */
export const SYSTEM_GENESIS_SEED = 'provably-fair-genesis-seed-crash-game-v1';

/**
 * ProvablyFairService — pure TypeScript/Node.js domain service (zero framework
 * dependencies) that implements the cryptographic provably-fair protocol for
 * the Crash Game.
 *
 * ## Protocol Overview
 *
 * 1. Before the round opens for bets, the server generates a random `serverSeed`
 *    and publishes only its SHA256 hash (`serverSeedHash`).
 * 2. The `clientSeed` is the SHA256 hash of the *previous* round's `serverSeed`,
 *    forming an immutable hash chain.  Round 1 uses the well-known genesis seed.
 * 3. The `crashPoint` is derived deterministically from `serverSeed`, `clientSeed`,
 *    and a per-round `nonce` via HMAC-SHA256.  It cannot be altered after bets are
 *    placed without invalidating the published hash.
 * 4. After the round crashes, the raw `serverSeed` is revealed.  Anyone can
 *    rerun `calculateCrashPoint` and compare the result to the announced value.
 *
 * ## Crash Point Formula
 *
 * ```
 * combined  = clientSeed + ':' + nonce
 * hmac      = HMAC-SHA256(key=serverSeed, data=combined)
 * h         = parseInt(hmac[0..7], 16)   // first 4 bytes as uint32
 * e         = 2^32
 *
 * if (h % 33 === 0)  → 1.00  (house edge ~3 %)
 * else               → max(1.00, floor((100 * e * 0.96) / (e - h)) / 100)
 * ```
 */
export class ProvablyFairService {
  // --------------------------------------------------------------------------
  // Seed generation
  // --------------------------------------------------------------------------

  /**
   * Generates a cryptographically secure 32-byte server seed.
   *
   * The returned value MUST be kept secret until the round crashes.
   * Only `hashServerSeed(serverSeed)` is published before the round starts.
   */
  generateServerSeed(): string {
    return randomBytes(32).toString('hex');
  }

  /**
   * Returns the SHA256 hex digest of `serverSeed`.
   * This is the value published to players before bets open.
   *
   * @throws {InvalidServerSeedError} if `serverSeed` is empty or not a string.
   */
  hashServerSeed(serverSeed: string): string {
    this._validateSeed(serverSeed, 'serverSeed');
    return createHash('sha256').update(serverSeed).digest('hex');
  }

  /**
   * Derives the client seed for the current round from the previous round's
   * server seed, forming an immutable hash chain.
   *
   * For round 1, pass `undefined` (or omit the argument) and the system
   * genesis seed is used instead.
   *
   * @param previousServerSeed - Raw server seed from the previous round.
   *   Omit for round 1.
   */
  generateClientSeed(previousServerSeed?: string): string {
    const source = previousServerSeed ?? SYSTEM_GENESIS_SEED;
    return createHash('sha256').update(source).digest('hex');
  }

  // --------------------------------------------------------------------------
  // Core algorithm
  // --------------------------------------------------------------------------

  /**
   * Computes the crash point deterministically from the round inputs.
   *
   * Always produces the same output for the same inputs.  Never calls
   * `Math.random()`.
   *
   * @param serverSeed  - Raw (secret) server seed for this round.
   * @param clientSeed  - Public client seed derived from the previous round.
   * @param nonce       - Per-round nonce (monotonically increasing integer).
   * @returns Crash multiplier >= 1.00, rounded to two decimal places.
   *
   * @throws {InvalidServerSeedError} if `serverSeed` is invalid.
   * @throws {InvalidClientSeedError} if `clientSeed` is invalid.
   */
  calculateCrashPoint(serverSeed: string, clientSeed: string, nonce: number): number {
    this._validateSeed(serverSeed, 'serverSeed');
    this._validateSeed(clientSeed, 'clientSeed');

    const combined = `${clientSeed}:${nonce}`;
    const hmac = createHmac('sha256', serverSeed).update(combined).digest('hex');
    const h = parseInt(hmac.slice(0, 8), 16);
    const e = Math.pow(2, 32);

    // House edge: ~3 % of rounds crash immediately at 1.00x.
    if (h % 33 === 0) return 1.00;

    const result = Math.floor((100 * e * 0.96) / (e - h)) / 100;
    return Math.max(1.00, result);
  }

  // --------------------------------------------------------------------------
  // Verification
  // --------------------------------------------------------------------------

  /**
   * Verifies that a round's announced crash point matches what the seeds
   * deterministically produce.
   *
   * Tolerates floating-point rounding errors up to 0.001.
   *
   * @param serverSeed       - Raw server seed revealed after the round.
   * @param clientSeed       - Public client seed used during the round.
   * @param nonce            - Nonce used during the round.
   * @param claimedCrashPoint - The crash point announced by the server.
   * @returns `true` if the recalculated value matches `claimedCrashPoint`.
   */
  verify(
    serverSeed: string,
    clientSeed: string,
    nonce: number,
    claimedCrashPoint: number,
  ): boolean {
    try {
      const calculated = this.calculateCrashPoint(serverSeed, clientSeed, nonce);
      return Math.abs(calculated - claimedCrashPoint) < 0.001;
    } catch {
      return false;
    }
  }

  // --------------------------------------------------------------------------
  // Private helpers
  // --------------------------------------------------------------------------

  private _validateSeed(seed: string, fieldName: 'serverSeed' | 'clientSeed'): void {
    if (typeof seed !== 'string' || seed.length === 0) {
      if (fieldName === 'serverSeed') {
        throw new InvalidServerSeedError(`${fieldName} must be a non-empty string`);
      }
      throw new InvalidClientSeedError(`${fieldName} must be a non-empty string`);
    }
  }
}
