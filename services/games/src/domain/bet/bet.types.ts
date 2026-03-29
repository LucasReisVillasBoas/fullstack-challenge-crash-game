/**
 * BetState — string literal union representing all valid states in the
 * Bet aggregate state machine.
 *
 * State transitions:
 *   PENDING → CASHED_OUT  (via cashOut(multiplier))
 *   PENDING → LOST        (via markAsLost())
 *
 * CASHED_OUT and LOST are both terminal states.
 */
export type BetState = 'PENDING' | 'CASHED_OUT' | 'LOST';

/**
 * Snapshot of all data belonging to a Bet aggregate.
 * All monetary values are bigint (whole cents).
 */
export interface BetSnapshot {
  readonly id: string;
  readonly roundId: string;
  readonly playerId: string;
  readonly amountCents: bigint;
  readonly state: BetState;
  /**
   * Null until the bet is cashed out.
   * Precision: payoutCents = amountCents * round(multiplier * 100) / 100n
   * using bigint integer division (truncation toward zero).
   */
  readonly payoutCents: bigint | null;
  /** Multiplier value at the time of cashout (float), null otherwise. */
  readonly cashoutMultiplier: number | null;
  readonly createdAt: Date;
  readonly settledAt: Date | null;
}
