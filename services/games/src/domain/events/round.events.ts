import { DomainEvent } from './domain-event.interface';

// ---------------------------------------------------------------------------
// RoundStartedEvent
// ---------------------------------------------------------------------------

/**
 * Emitted when a Round transitions from WAITING_BETS → RUNNING.
 */
export class RoundStartedEvent implements DomainEvent {
  readonly eventType = 'RoundStartedEvent' as const;

  constructor(
    readonly eventId: string,
    readonly occurredAt: Date,
    readonly roundId: string,
  ) {}
}

// ---------------------------------------------------------------------------
// RoundCrashedEvent
// ---------------------------------------------------------------------------

/**
 * Emitted when a Round transitions from RUNNING → CRASHED.
 */
export class RoundCrashedEvent implements DomainEvent {
  readonly eventType = 'RoundCrashedEvent' as const;

  constructor(
    readonly eventId: string,
    readonly occurredAt: Date,
    readonly roundId: string,
    /** Numeric multiplier value at which the round crashed (float >= 1.00). */
    readonly crashPoint: number,
  ) {}
}
