/**
 * Domain errors for the Provably Fair subsystem.
 *
 * All errors extend the built-in Error, set this.name for reliable
 * instanceof checks across compilation targets, and call
 * Object.setPrototypeOf to restore the prototype chain when transpiled
 * to ES5 (required for proper instanceof behaviour in TypeScript).
 */

export class InvalidServerSeedError extends Error {
  constructor(reason?: string) {
    super(reason ?? 'Server seed is invalid or malformed');
    this.name = 'InvalidServerSeedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class InvalidClientSeedError extends Error {
  constructor(reason?: string) {
    super(reason ?? 'Client seed is invalid or malformed');
    this.name = 'InvalidClientSeedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class VerificationFailedError extends Error {
  constructor(reason?: string) {
    super(reason ?? 'Round verification failed: recalculated crash point does not match claimed value');
    this.name = 'VerificationFailedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
