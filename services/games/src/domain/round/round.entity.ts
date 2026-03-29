import { DomainEvent } from '../events/domain-event.interface';
import { RoundStartedEvent, RoundCrashedEvent } from '../events/round.events';
import { BetPlacedEvent } from '../events/bet.events';
import { CrashPoint } from '../value-objects/crash-point.vo';
import { BetAmount } from '../value-objects/bet-amount.vo';
import {
  RoundNotAcceptingBetsError,
  RoundNotRunningError,
  BetAlreadyExistsError,
} from '../errors/game.errors';
import { RoundState, RoundSnapshot } from './round.types';

/** Generates a UUID v4-compatible string using the Web Crypto API (Node 19+). */
function generateId(): string {
  return crypto.randomUUID();
}

/**
 * Round — Aggregate Root for the game session lifecycle.
 *
 * State machine:
 *   WAITING_BETS → RUNNING → CRASHED
 *
 * Design decisions:
 *   - Bets are referenced by ID only (no embedded Bet objects). This keeps
 *     Round's aggregate boundary tight and avoids loading all Bet data when
 *     only Round state matters. The application layer coordinates loading
 *     Bet aggregates when cashout/settlement logic is needed.
 *   - playerBetMap is a Map<playerId, betId> to enforce one-bet-per-player
 *     in O(1) without scanning an array.
 *   - domainEvents are cleared by the application layer after successful
 *     dispatch. The aggregate only appends events; it never removes them
 *     except through pullDomainEvents().
 */
export class Round {
  private readonly _id: string;
  private _state: RoundState;
  private readonly _betIds: string[];
  /** Maps playerId → betId; enforces one bet per player. */
  private readonly _playerBetMap: Map<string, string>;
  private readonly _createdAt: Date;
  private _startedAt: Date | null;
  private _crashedAt: Date | null;
  private _crashPoint: number | null;
  private readonly _domainEvents: DomainEvent[];

  private constructor(
    id: string,
    state: RoundState,
    betIds: string[],
    playerBetMap: Map<string, string>,
    createdAt: Date,
    startedAt: Date | null,
    crashedAt: Date | null,
    crashPoint: number | null,
  ) {
    this._id = id;
    this._state = state;
    this._betIds = betIds;
    this._playerBetMap = playerBetMap;
    this._createdAt = createdAt;
    this._startedAt = startedAt;
    this._crashedAt = crashedAt;
    this._crashPoint = crashPoint;
    this._domainEvents = [];
  }

  // --------------------------------------------------------------------------
  // Factory methods
  // --------------------------------------------------------------------------

  /**
   * Creates a brand-new Round in WAITING_BETS state.
   * @param id - Optional explicit ID; a UUID is generated when omitted.
   * @postcondition state === WAITING_BETS, no domain events emitted yet.
   */
  static create(id?: string): Round {
    return new Round(
      id ?? generateId(),
      'WAITING_BETS',
      [],
      new Map(),
      new Date(),
      null,
      null,
      null,
    );
  }

  /**
   * Reconstitutes a Round from a persisted snapshot without triggering
   * domain events. Used by repository implementations.
   *
   * @param snapshot - Persisted state bag.
   * @param playerBetMap - Map<playerId, betId> rebuilt from persisted bets.
   */
  static reconstitute(
    snapshot: RoundSnapshot,
    playerBetMap: Map<string, string>,
  ): Round {
    return new Round(
      snapshot.id,
      snapshot.state,
      [...snapshot.betIds],
      new Map(playerBetMap),
      snapshot.createdAt,
      snapshot.startedAt,
      snapshot.crashedAt,
      snapshot.crashPoint,
    );
  }

  // --------------------------------------------------------------------------
  // Identity & accessors (no business logic here — no setters)
  // --------------------------------------------------------------------------

  get id(): string {
    return this._id;
  }

  get state(): RoundState {
    return this._state;
  }

  get betIds(): readonly string[] {
    return this._betIds;
  }

  get createdAt(): Date {
    return this._createdAt;
  }

  get startedAt(): Date | null {
    return this._startedAt;
  }

  get crashedAt(): Date | null {
    return this._crashedAt;
  }

  get crashPoint(): number | null {
    return this._crashPoint;
  }

  // --------------------------------------------------------------------------
  // Domain commands
  // --------------------------------------------------------------------------

  /**
   * Places a bet in the round.
   *
   * Preconditions:
   *   - state === WAITING_BETS
   *   - playerId has no existing bet in this round
   *
   * Postconditions:
   *   - betId is added to betIds
   *   - playerId → betId recorded in playerBetMap
   *   - BetPlacedEvent emitted
   *
   * @param betId - The ID of the Bet aggregate being registered.
   * @param playerId - Owner of the bet.
   * @param amount - Validated BetAmount value object.
   * @throws {RoundNotAcceptingBetsError} When state !== WAITING_BETS.
   * @throws {BetAlreadyExistsError} When playerId already has a bet.
   */
  placeBet(betId: string, playerId: string, amount: BetAmount): void {
    if (this._state !== 'WAITING_BETS') {
      throw new RoundNotAcceptingBetsError(this._id, this._state);
    }
    if (this._playerBetMap.has(playerId)) {
      throw new BetAlreadyExistsError(playerId, this._id);
    }

    this._betIds.push(betId);
    this._playerBetMap.set(playerId, betId);

    this._domainEvents.push(
      new BetPlacedEvent(
        generateId(),
        new Date(),
        betId,
        this._id,
        playerId,
        amount.value,
      ),
    );
  }

  /**
   * Transitions the round from WAITING_BETS to RUNNING.
   *
   * Preconditions:
   *   - state === WAITING_BETS
   *
   * Postconditions:
   *   - state === RUNNING
   *   - startedAt recorded
   *   - RoundStartedEvent emitted
   *
   * @throws {RoundNotAcceptingBetsError} When state !== WAITING_BETS.
   */
  startRound(): void {
    if (this._state !== 'WAITING_BETS') {
      throw new RoundNotAcceptingBetsError(this._id, this._state);
    }

    this._state = 'RUNNING';
    this._startedAt = new Date();

    this._domainEvents.push(
      new RoundStartedEvent(generateId(), this._startedAt, this._id),
    );
  }

  /**
   * Validates that a cashout signal for a given player is acceptable.
   * Round enforces the RUNNING state guard; Bet.cashOut() is called by the
   * application layer after this check passes.
   *
   * Preconditions:
   *   - state === RUNNING
   *
   * @param playerId - The player requesting cashout (used for logging clarity).
   * @throws {RoundNotRunningError} When state !== RUNNING.
   */
  assertRunningForCashout(playerId: string): void {
    if (this._state !== 'RUNNING') {
      throw new RoundNotRunningError(this._id, this._state);
    }
    // playerId parameter is kept for future extension (e.g. per-player guards).
    void playerId;
  }

  /**
   * Transitions the round from RUNNING to CRASHED (terminal state).
   *
   * Preconditions:
   *   - state === RUNNING
   *
   * Postconditions:
   *   - state === CRASHED
   *   - crashedAt recorded
   *   - crashPoint stored
   *   - RoundCrashedEvent emitted
   *
   * @param crashPoint - The CrashPoint value object representing the crash multiplier.
   * @throws {RoundNotRunningError} When state !== RUNNING.
   */
  crash(crashPoint: CrashPoint): void {
    if (this._state !== 'RUNNING') {
      throw new RoundNotRunningError(this._id, this._state);
    }

    this._state = 'CRASHED';
    this._crashedAt = new Date();
    this._crashPoint = crashPoint.multiplier.value;

    this._domainEvents.push(
      new RoundCrashedEvent(
        generateId(),
        this._crashedAt,
        this._id,
        crashPoint.multiplier.value,
      ),
    );
  }

  /**
   * Returns a snapshot of the Round's persistent state.
   * Safe to pass to repository adapters.
   */
  toSnapshot(): RoundSnapshot {
    return {
      id: this._id,
      state: this._state,
      betIds: [...this._betIds],
      createdAt: this._createdAt,
      startedAt: this._startedAt,
      crashedAt: this._crashedAt,
      crashPoint: this._crashPoint,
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

  /**
   * Returns the betId associated with a player in this round, or undefined
   * if the player has no bet.
   */
  getBetIdForPlayer(playerId: string): string | undefined {
    return this._playerBetMap.get(playerId);
  }
}
