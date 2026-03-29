import { DomainEvent } from './domain-event.interface';

// ---------------------------------------------------------------------------
// WalletDebitedEvent
// ---------------------------------------------------------------------------

/**
 * Emitted when a Wallet balance is decreased via debit() or reserve().
 */
export class WalletDebitedEvent implements DomainEvent {
  readonly eventType = 'WalletDebitedEvent' as const;

  constructor(
    readonly eventId: string,
    readonly occurredAt: Date,
    readonly walletId: string,
    readonly playerId: string,
    /** Amount debited in whole cents (bigint). */
    readonly amountCents: bigint,
    /** New balance after the debit in whole cents (bigint). */
    readonly newBalanceCents: bigint,
  ) {}
}

// ---------------------------------------------------------------------------
// WalletCreditedEvent
// ---------------------------------------------------------------------------

/**
 * Emitted when a Wallet balance is increased via credit().
 */
export class WalletCreditedEvent implements DomainEvent {
  readonly eventType = 'WalletCreditedEvent' as const;

  constructor(
    readonly eventId: string,
    readonly occurredAt: Date,
    readonly walletId: string,
    readonly playerId: string,
    /** Amount credited in whole cents (bigint). */
    readonly amountCents: bigint,
    /** New balance after the credit in whole cents (bigint). */
    readonly newBalanceCents: bigint,
  ) {}
}
