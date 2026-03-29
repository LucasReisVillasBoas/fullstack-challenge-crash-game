/**
 * Game domain errors.
 *
 * Every error extends the native Error class, sets `this.name` to its class
 * name, and provides a structured, descriptive message.
 * Never throw generic `new Error('string')` inside domain code.
 */

// ---------------------------------------------------------------------------
// Bet Amount
// ---------------------------------------------------------------------------

/**
 * Thrown when a BetAmount is constructed with a value outside the allowed
 * range [minCents, maxCents].
 */
export class InvalidBetAmountError extends Error {
  constructor(
    readonly amountCents: bigint,
    readonly minCents: bigint,
    readonly maxCents: bigint,
  ) {
    super(
      `Invalid bet amount: ${amountCents}n cents. ` +
        `Must be between ${minCents}n and ${maxCents}n cents inclusive.`,
    );
    this.name = 'InvalidBetAmountError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ---------------------------------------------------------------------------
// Multiplier
// ---------------------------------------------------------------------------

/**
 * Thrown when a Multiplier is constructed with a value < 1.00.
 */
export class InvalidMultiplierError extends Error {
  constructor(readonly receivedValue: number) {
    super(
      `Invalid multiplier: ${receivedValue}. Multiplier must be >= 1.00.`,
    );
    this.name = 'InvalidMultiplierError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ---------------------------------------------------------------------------
// Round state-machine
// ---------------------------------------------------------------------------

/**
 * Thrown when a bet is placed on a Round that is not in WAITING_BETS state.
 */
export class RoundNotAcceptingBetsError extends Error {
  constructor(readonly roundId: string, readonly currentState: string) {
    super(
      `Round "${roundId}" is not accepting bets. ` +
        `Current state: ${currentState}. Expected: WAITING_BETS.`,
    );
    this.name = 'RoundNotAcceptingBetsError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown when a cashout signal is processed against a Round that is not in
 * RUNNING state.
 */
export class RoundNotRunningError extends Error {
  constructor(readonly roundId: string, readonly currentState: string) {
    super(
      `Round "${roundId}" is not running. ` +
        `Current state: ${currentState}. Expected: RUNNING.`,
    );
    this.name = 'RoundNotRunningError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ---------------------------------------------------------------------------
// Bet uniqueness
// ---------------------------------------------------------------------------

/**
 * Thrown when a player attempts to place more than one Bet in the same Round.
 */
export class BetAlreadyExistsError extends Error {
  constructor(readonly playerId: string, readonly roundId: string) {
    super(
      `Player "${playerId}" already has a bet in round "${roundId}".`,
    );
    this.name = 'BetAlreadyExistsError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ---------------------------------------------------------------------------
// Bet settlement
// ---------------------------------------------------------------------------

/**
 * Thrown when a cashOut or markAsLost transition is attempted on a Bet that
 * is already settled (CASHED_OUT or LOST).
 */
export class BetAlreadySettledError extends Error {
  constructor(readonly betId: string, readonly currentState: string) {
    super(
      `Bet "${betId}" is already settled with state: ${currentState}. ` +
        `No further state transitions are allowed.`,
    );
    this.name = 'BetAlreadySettledError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
