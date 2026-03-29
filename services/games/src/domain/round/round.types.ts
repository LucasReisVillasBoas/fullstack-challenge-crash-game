/**
 * RoundState — string literal union representing all valid states in the
 * Round aggregate state machine.
 *
 * State transitions:
 *   WAITING_BETS → RUNNING   (via startRound())
 *   RUNNING      → CRASHED   (via crash(crashPoint))
 *
 * CRASHED is a terminal state; no further mutations are permitted.
 */
export type RoundState = 'WAITING_BETS' | 'RUNNING' | 'CRASHED';

/**
 * Snapshot of all data belonging to a Round aggregate, suitable for
 * persistence or event payloads. All monetary values are bigint.
 */
export interface RoundSnapshot {
  readonly id: string;
  readonly state: RoundState;
  /** Ordered list of bet IDs placed in this round. */
  readonly betIds: readonly string[];
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly crashedAt: Date | null;
  /** Null until the round crashes. */
  readonly crashPoint: number | null;
}
