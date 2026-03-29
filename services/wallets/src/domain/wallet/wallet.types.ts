/**
 * Snapshot of all data belonging to a Wallet aggregate.
 * All monetary values are bigint (whole cents).
 */
export interface WalletSnapshot {
  readonly id: string;
  readonly playerId: string;
  /** Current balance in whole cents. Always >= 0n. */
  readonly balanceCents: bigint;
  /**
   * Optimistic concurrency token. Incremented on every mutating operation.
   * Repository implementations must enforce version checks on save().
   */
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}
