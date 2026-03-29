/**
 * Wallet domain errors.
 *
 * Every error extends the native Error class, sets `this.name` to its class
 * name, and provides a structured, descriptive message.
 */

// ---------------------------------------------------------------------------
// Balance constraints
// ---------------------------------------------------------------------------

/**
 * Thrown when a debit or reserve operation would drive the balance below zero,
 * or when an amount is invalid.
 */
export class InsufficientFundsError extends Error {
  constructor(
    readonly walletId: string,
    readonly balanceCents: bigint,
    readonly requestedCents: bigint,
  ) {
    super(
      `Insufficient funds in wallet "${walletId}". ` +
        `Balance: ${balanceCents}n cents. Requested: ${requestedCents}n cents.`,
    );
    this.name = 'InsufficientFundsError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown when an operation receives an amount <= 0n, which is never
 * semantically valid for credit, debit, or reserve operations.
 */
export class InvalidAmountError extends Error {
  constructor(readonly receivedAmount: bigint, readonly operation: string) {
    super(
      `Invalid amount for operation "${operation}": ${receivedAmount}n. ` +
        `Amount must be > 0n.`,
    );
    this.name = 'InvalidAmountError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ---------------------------------------------------------------------------
// Wallet lookup errors
// ---------------------------------------------------------------------------

/**
 * Thrown when a wallet cannot be found for the given player ID.
 */
export class WalletNotFoundError extends Error {
  constructor(readonly playerId: string) {
    super(`Wallet not found for player "${playerId}".`);
    this.name = 'WalletNotFoundError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown when attempting to create a wallet that already exists.
 */
export class WalletAlreadyExistsError extends Error {
  constructor(readonly playerId: string) {
    super(`Wallet already exists for player "${playerId}".`);
    this.name = 'WalletAlreadyExistsError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
