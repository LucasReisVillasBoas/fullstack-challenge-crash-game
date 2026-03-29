import { InvalidBetAmountError } from '../errors/game.errors';

/** Minimum bet in whole cents: R$1,00 */
const MIN_BET_CENTS = 100n;

/** Maximum bet in whole cents: R$1.000,00 */
const MAX_BET_CENTS = 100_000n;

/**
 * BetAmount — immutable value object encapsulating a validated bet in cents.
 *
 * Invariants:
 *   - value >= 100n  (R$1,00)
 *   - value <= 100_000n  (R$1.000,00)
 *
 * All monetary arithmetic must remain in bigint.
 */
export class BetAmount {
  readonly value: bigint;

  /**
   * @param cents - Bet value expressed as whole cents (bigint).
   * @throws {InvalidBetAmountError} When cents is outside [100n, 100_000n].
   */
  constructor(cents: bigint) {
    if (cents < MIN_BET_CENTS || cents > MAX_BET_CENTS) {
      throw new InvalidBetAmountError(cents, MIN_BET_CENTS, MAX_BET_CENTS);
    }
    this.value = cents;
  }

  /**
   * Structural equality check.
   * @param other - Another BetAmount instance.
   * @returns true when both amounts are identical.
   */
  equals(other: BetAmount): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return `BetAmount(${this.value}n)`;
  }
}
