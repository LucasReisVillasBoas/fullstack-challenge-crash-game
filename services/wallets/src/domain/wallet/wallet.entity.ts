import { DomainEvent } from '../events/domain-event.interface';
import { WalletCreditedEvent, WalletDebitedEvent } from '../events/wallet.events';
import { InsufficientFundsError, InvalidAmountError } from '../errors/wallet.errors';
import { WalletSnapshot } from './wallet.types';

/** Generates a UUID v4-compatible string using the Web Crypto API (Node 19+). */
function generateId(): string {
  return crypto.randomUUID();
}

/**
 * Wallet — Aggregate Root representing a player's balance.
 *
 * Invariants:
 *   - balanceCents >= 0n ALWAYS
 *   - Every operation amount > 0n
 *
 * Optimistic concurrency:
 *   The `version` field is incremented on every mutating operation. The
 *   repository adapter must enforce that no concurrent write with a stale
 *   version succeeds (e.g. via a WHERE version = $old_version UPDATE clause
 *   or equivalent OCC mechanism).
 *
 * reserve() strategy:
 *   reserve() is semantically identical to debit() in this implementation —
 *   it immediately reduces balanceCents and emits WalletDebitedEvent. The
 *   distinction between "reserved" and "spent" funds is tracked at the
 *   application/saga layer, not inside the aggregate. This keeps the aggregate
 *   simple and avoids a dedicated "reserved" ledger whose reconciliation logic
 *   belongs to the application layer.
 */
export class Wallet {
  private readonly _id: string;
  private readonly _playerId: string;
  private _balanceCents: bigint;
  private _version: number;
  private readonly _createdAt: Date;
  private _updatedAt: Date;
  private readonly _domainEvents: DomainEvent[];

  private constructor(
    id: string,
    playerId: string,
    balanceCents: bigint,
    version: number,
    createdAt: Date,
    updatedAt: Date,
  ) {
    this._id = id;
    this._playerId = playerId;
    this._balanceCents = balanceCents;
    this._version = version;
    this._createdAt = createdAt;
    this._updatedAt = updatedAt;
    this._domainEvents = [];
  }

  // --------------------------------------------------------------------------
  // Factory methods
  // --------------------------------------------------------------------------

  /**
   * Creates a new Wallet with zero balance.
   *
   * @param playerId - Owner of the wallet.
   * @param id - Optional explicit ID; a UUID is generated when omitted.
   * @postcondition balanceCents === 0n, version === 0
   */
  static create(playerId: string, id?: string): Wallet {
    const now = new Date();
    return new Wallet(id ?? generateId(), playerId, 0n, 0, now, now);
  }

  /**
   * Reconstitutes a Wallet from a persisted snapshot without triggering events.
   */
  static reconstitute(snapshot: WalletSnapshot): Wallet {
    return new Wallet(
      snapshot.id,
      snapshot.playerId,
      snapshot.balanceCents,
      snapshot.version,
      snapshot.createdAt,
      snapshot.updatedAt,
    );
  }

  // --------------------------------------------------------------------------
  // Accessors
  // --------------------------------------------------------------------------

  get id(): string {
    return this._id;
  }

  get playerId(): string {
    return this._playerId;
  }

  get balanceCents(): bigint {
    return this._balanceCents;
  }

  get version(): number {
    return this._version;
  }

  get createdAt(): Date {
    return this._createdAt;
  }

  get updatedAt(): Date {
    return this._updatedAt;
  }

  // --------------------------------------------------------------------------
  // Domain commands
  // --------------------------------------------------------------------------

  /**
   * Increases the wallet balance.
   *
   * Preconditions:
   *   - amount > 0n
   *
   * Postconditions:
   *   - balanceCents += amount
   *   - version incremented
   *   - WalletCreditedEvent emitted
   *
   * @param amount - Amount in whole cents to credit (bigint).
   * @throws {InvalidAmountError} When amount <= 0n.
   */
  credit(amount: bigint): void {
    if (amount <= 0n) {
      throw new InvalidAmountError(amount, 'credit');
    }

    this._balanceCents += amount;
    this._version += 1;
    this._updatedAt = new Date();

    this._domainEvents.push(
      new WalletCreditedEvent(
        generateId(),
        this._updatedAt,
        this._id,
        this._playerId,
        amount,
        this._balanceCents,
      ),
    );
  }

  /**
   * Decreases the wallet balance.
   *
   * Preconditions:
   *   - amount > 0n
   *   - balanceCents - amount >= 0n
   *
   * Postconditions:
   *   - balanceCents -= amount
   *   - version incremented
   *   - WalletDebitedEvent emitted
   *
   * @param amount - Amount in whole cents to debit (bigint).
   * @throws {InvalidAmountError} When amount <= 0n.
   * @throws {InsufficientFundsError} When balance < amount.
   */
  debit(amount: bigint): void {
    if (amount <= 0n) {
      throw new InvalidAmountError(amount, 'debit');
    }
    if (this._balanceCents - amount < 0n) {
      throw new InsufficientFundsError(this._id, this._balanceCents, amount);
    }

    this._balanceCents -= amount;
    this._version += 1;
    this._updatedAt = new Date();

    this._domainEvents.push(
      new WalletDebitedEvent(
        generateId(),
        this._updatedAt,
        this._id,
        this._playerId,
        amount,
        this._balanceCents,
      ),
    );
  }

  /**
   * Earmarks funds by immediately reducing the balance (aliases debit()).
   *
   * Preconditions:
   *   - amount > 0n
   *   - balanceCents - amount >= 0n
   *
   * Postconditions:
   *   - balanceCents -= amount
   *   - version incremented
   *   - WalletDebitedEvent emitted (same event type as debit)
   *
   * Design note: reservation tracking (e.g. reverting a reserve on bet loss)
   * is managed by the application saga layer, not this aggregate. The aggregate
   * simply enforces that funds are available before reducing the balance.
   *
   * @param amount - Amount in whole cents to reserve (bigint).
   * @throws {InvalidAmountError} When amount <= 0n.
   * @throws {InsufficientFundsError} When balance < amount.
   */
  reserve(amount: bigint): void {
    // Semantically earmarks funds; mechanically identical to debit().
    this.debit(amount);
  }

  /**
   * Returns a snapshot of the Wallet's persistent state.
   */
  toSnapshot(): WalletSnapshot {
    return {
      id: this._id,
      playerId: this._playerId,
      balanceCents: this._balanceCents,
      version: this._version,
      createdAt: this._createdAt,
      updatedAt: this._updatedAt,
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
