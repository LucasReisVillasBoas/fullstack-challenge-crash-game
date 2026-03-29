import { DomainEvent } from './domain-event.interface';

// ---------------------------------------------------------------------------
// BetPlacedEvent
// ---------------------------------------------------------------------------

/**
 * Emitted when a new Bet is accepted by a Round in WAITING_BETS state.
 */
export class BetPlacedEvent implements DomainEvent {
  readonly eventType = 'BetPlacedEvent' as const;

  constructor(
    readonly eventId: string,
    readonly occurredAt: Date,
    readonly betId: string,
    readonly roundId: string,
    readonly playerId: string,
    /** Bet value in whole cents (bigint). */
    readonly amountCents: bigint,
  ) {}
}

// ---------------------------------------------------------------------------
// BetCashedOutEvent
// ---------------------------------------------------------------------------

/**
 * Emitted when a Bet transitions from PENDING → CASHED_OUT.
 *
 * Precision strategy: payoutCents = amountCents * round(multiplier * 100) / 100
 * using bigint integer division (truncation toward zero). This preserves
 * sub-cent accuracy up to two decimal places of the multiplier and avoids
 * floating-point drift in the final cent amount.
 */
export class BetCashedOutEvent implements DomainEvent {
  readonly eventType = 'BetCashedOutEvent' as const;

  constructor(
    readonly eventId: string,
    readonly occurredAt: Date,
    readonly betId: string,
    readonly roundId: string,
    readonly playerId: string,
    /** Multiplier value at cashout time (float). */
    readonly multiplier: number,
    /** Net payout in whole cents (bigint). */
    readonly payoutCents: bigint,
  ) {}
}
