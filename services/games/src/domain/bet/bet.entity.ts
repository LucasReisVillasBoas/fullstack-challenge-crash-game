import { DomainEvent } from '../events/domain-event.interface';
import { BetCashedOutEvent } from '../events/bet.events';
import { BetAmount } from '../value-objects/bet-amount.vo';
import { Multiplier } from '../value-objects/multiplier.vo';
import { BetAlreadySettledError } from '../errors/game.errors';
import { BetState, BetSnapshot } from './bet.types';

/** Generates a UUID v4-compatible string using the Web Crypto API (Node 19+). */
function generateId(): string {
  return crypto.randomUUID();
}

/**
 * Bet — Aggregate Root representing a single player's wager in a Round.
 *
 * State machine:
 *   PENDING → CASHED_OUT  (cashOut)
 *   PENDING → LOST        (markAsLost)
 *
 * Precision strategy for payoutCents:
 *   payoutCents = amountCents * BigInt(Math.round(multiplier * 100)) / 100n
 *
 *   Rationale: multiplier.value is a float with up to 2 meaningful decimal
 *   places (e.g. 1.50, 2.75). Multiplying by 100 and rounding converts it to
 *   the nearest integer of hundredths (e.g. 150, 275). The amountCents ×
 *   multiplier_hundredths product is then integer-divided by 100n (bigint
 *   integer division truncates toward zero, discarding sub-cent remainders).
 *   This matches standard financial rounding (banker's rounding is NOT used
 *   here; truncation favours the house by at most 1 cent).
 *
 * Design decisions:
 *   - Bet does NOT hold a reference to its owning Round. Round enforces the
 *     RUNNING guard via assertRunningForCashout() before calling bet.cashOut().
 *   - BetAmount is embedded (value object), because the amount is an intrinsic
 *     attribute of the Bet — it does not have its own lifecycle.
 */
export class Bet {
  private readonly _id: string;
  private readonly _roundId: string;
  private readonly _playerId: string;
  private readonly _amount: BetAmount;
  private _state: BetState;
  private _payoutCents: bigint | null;
  private _cashoutMultiplier: number | null;
  private readonly _createdAt: Date;
  private _settledAt: Date | null;
  private readonly _domainEvents: DomainEvent[];

  private constructor(
    id: string,
    roundId: string,
    playerId: string,
    amount: BetAmount,
    state: BetState,
    payoutCents: bigint | null,
    cashoutMultiplier: number | null,
    createdAt: Date,
    settledAt: Date | null,
  ) {
    this._id = id;
    this._roundId = roundId;
    this._playerId = playerId;
    this._amount = amount;
    this._state = state;
    this._payoutCents = payoutCents;
    this._cashoutMultiplier = cashoutMultiplier;
    this._createdAt = createdAt;
    this._settledAt = settledAt;
    this._domainEvents = [];
  }

  // --------------------------------------------------------------------------
  // Factory methods
  // --------------------------------------------------------------------------

  /**
   * Creates a new Bet in PENDING state.
   *
   * @param roundId - Owning Round ID.
   * @param playerId - Player who placed the bet.
   * @param amount - Validated BetAmount value object.
   * @param id - Optional explicit ID; a UUID is generated when omitted.
   * @postcondition state === PENDING, no domain events emitted (BetPlacedEvent
   *   is emitted by Round.placeBet() instead, keeping aggregate coupling minimal).
   */
  static create(
    roundId: string,
    playerId: string,
    amount: BetAmount,
    id?: string,
  ): Bet {
    return new Bet(
      id ?? generateId(),
      roundId,
      playerId,
      amount,
      'PENDING',
      null,
      null,
      new Date(),
      null,
    );
  }

  /**
   * Reconstitutes a Bet from a persisted snapshot without triggering events.
   */
  static reconstitute(snapshot: BetSnapshot): Bet {
    return new Bet(
      snapshot.id,
      snapshot.roundId,
      snapshot.playerId,
      new BetAmount(snapshot.amountCents),
      snapshot.state,
      snapshot.payoutCents,
      snapshot.cashoutMultiplier,
      snapshot.createdAt,
      snapshot.settledAt,
    );
  }

  // --------------------------------------------------------------------------
  // Accessors
  // --------------------------------------------------------------------------

  get id(): string {
    return this._id;
  }

  get roundId(): string {
    return this._roundId;
  }

  get playerId(): string {
    return this._playerId;
  }

  get amount(): BetAmount {
    return this._amount;
  }

  get state(): BetState {
    return this._state;
  }

  get payoutCents(): bigint | null {
    return this._payoutCents;
  }

  get cashoutMultiplier(): number | null {
    return this._cashoutMultiplier;
  }

  get createdAt(): Date {
    return this._createdAt;
  }

  get settledAt(): Date | null {
    return this._settledAt;
  }

  // --------------------------------------------------------------------------
  // Domain commands
  // --------------------------------------------------------------------------

  /**
   * Settles the bet as CASHED_OUT.
   *
   * Preconditions:
   *   - state === PENDING
   *   - The owning Round must be in RUNNING state (enforced by Round before
   *     this method is invoked — see Round.assertRunningForCashout()).
   *
   * Postconditions:
   *   - state === CASHED_OUT
   *   - payoutCents calculated and stored
   *   - cashoutMultiplier stored
   *   - settledAt recorded
   *   - BetCashedOutEvent emitted
   *
   * Precision note (see class-level JSDoc):
   *   payoutCents = amountCents * BigInt(Math.round(multiplier.value * 100)) / 100n
   *   Integer division truncates sub-cent remainders toward zero.
   *
   * @param multiplier - Validated Multiplier value object at cashout time.
   * @throws {BetAlreadySettledError} When state is CASHED_OUT or LOST.
   */
  cashOut(multiplier: Multiplier): void {
    if (this._state !== 'PENDING') {
      throw new BetAlreadySettledError(this._id, this._state);
    }

    // Convert float multiplier to integer hundredths, then apply bigint math.
    // Example: multiplier=1.5 → 150n; 1000n * 150n / 100n = 1500n
    const multiplierHundredths = BigInt(Math.round(multiplier.value * 100));
    const payout = (this._amount.value * multiplierHundredths) / 100n;

    this._state = 'CASHED_OUT';
    this._payoutCents = payout;
    this._cashoutMultiplier = multiplier.value;
    this._settledAt = new Date();

    this._domainEvents.push(
      new BetCashedOutEvent(
        generateId(),
        this._settledAt,
        this._id,
        this._roundId,
        this._playerId,
        multiplier.value,
        payout,
      ),
    );
  }

  /**
   * Settles the bet as LOST (the round crashed before this player cashed out).
   *
   * Preconditions:
   *   - state === PENDING
   *
   * Postconditions:
   *   - state === LOST
   *   - settledAt recorded
   *   - No domain event emitted (spec does not require one for LOST bets).
   *
   * @throws {BetAlreadySettledError} When state is CASHED_OUT or LOST.
   */
  markAsLost(): void {
    if (this._state !== 'PENDING') {
      throw new BetAlreadySettledError(this._id, this._state);
    }

    this._state = 'LOST';
    this._settledAt = new Date();
  }

  /**
   * Returns a snapshot of the Bet's persistent state.
   */
  toSnapshot(): BetSnapshot {
    return {
      id: this._id,
      roundId: this._roundId,
      playerId: this._playerId,
      amountCents: this._amount.value,
      state: this._state,
      payoutCents: this._payoutCents,
      cashoutMultiplier: this._cashoutMultiplier,
      createdAt: this._createdAt,
      settledAt: this._settledAt,
    };
  }

  /**
   * Returns all queued domain events and clears the internal queue.
   * Must be called by the application layer after successful event dispatch.
   *
   * @returns Array of pending DomainEvent instances (may be empty).
   */
  pullDomainEvents(): DomainEvent[] {
    const events = [...this._domainEvents];
    this._domainEvents.length = 0;
    return events;
  }
}
