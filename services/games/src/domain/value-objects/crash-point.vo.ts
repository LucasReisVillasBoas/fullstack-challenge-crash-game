import { Multiplier } from './multiplier.vo';

/**
 * CrashPoint — immutable value object wrapping a Multiplier that denotes
 * the point at which a Round crashed.
 *
 * Delegates validation entirely to Multiplier; CrashPoint adds semantic clarity
 * without introducing new invariants.
 */
export class CrashPoint {
  readonly multiplier: Multiplier;

  /**
   * @param multiplier - A validated Multiplier instance (>= 1.00).
   */
  constructor(multiplier: Multiplier) {
    this.multiplier = multiplier;
  }

  /**
   * Structural equality by multiplier value.
   * @param other - Another CrashPoint instance.
   */
  equals(other: CrashPoint): boolean {
    return this.multiplier.equals(other.multiplier);
  }

  toString(): string {
    return `CrashPoint(${this.multiplier.value}x)`;
  }
}
