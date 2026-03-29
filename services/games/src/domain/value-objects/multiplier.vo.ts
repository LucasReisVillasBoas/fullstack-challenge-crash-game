import { InvalidMultiplierError } from '../errors/game.errors';

/** Minimum valid multiplier: 1.00× (break-even). */
const MIN_MULTIPLIER = 1.0;

/**
 * Multiplier — immutable value object representing a crash/cashout multiplier.
 *
 * Design note: `value` is intentionally a `number` (float), because multipliers
 * are dimensionless ratios, NOT monetary amounts. The prohibition against float
 * applies only to money. Multiplier × money uses a controlled integer conversion
 * in Bet.cashOut() to preserve cent precision.
 *
 * Invariants:
 *   - value >= 1.00
 */
export class Multiplier {
  readonly value: number;

  /**
   * @param value - Multiplier expressed as a float >= 1.00.
   * @throws {InvalidMultiplierError} When value < 1.00.
   */
  constructor(value: number) {
    if (value < MIN_MULTIPLIER) {
      throw new InvalidMultiplierError(value);
    }
    this.value = value;
  }

  /**
   * Structural equality — compares exact float representation.
   * For business comparisons prefer >= semantics at call sites.
   * @param other - Another Multiplier instance.
   */
  equals(other: Multiplier): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return `Multiplier(${this.value}x)`;
  }
}
